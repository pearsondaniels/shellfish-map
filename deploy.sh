#!/usr/bin/env bash
# Deploy the shellfish map to a private S3 bucket behind CloudFront (Origin Access Control).
# First run creates the bucket, OAC and distribution and records their ids in .deploy.env.
# Later runs just upload the site and invalidate the cache.
#
#   ./deploy.sh            # create if needed, upload, invalidate
#
# Needs AWS CLI credentials with S3 + CloudFront rights.
set -euo pipefail
cd "$(dirname "$0")"

REGION="${REGION:-us-west-2}"
STATE=.deploy.env
SITE_FILES=(index.html guide.html app.js styles.css icon.svg data/crab-seasons.json data/crab-areas.geojson data/razor-digs.json data/razor-beaches.geojson images/credits.json)
SITE_FILES+=(images/*.jpg)
CACHING_OPTIMIZED=658327ea-f89d-4fab-a63d-7e88639e58f6     # AWS managed cache policy
SECURITY_HEADERS=67f7725c-6f97-4210-82d7-5512b31e9d03      # AWS managed response headers policy

[ -f "$STATE" ] && source "$STATE"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="${BUCKET:-shellfish-map-$ACCOUNT}"

save() { printf 'BUCKET=%s\nDIST_ID=%s\nDOMAIN=%s\n' "$BUCKET" "${DIST_ID:-}" "${DOMAIN:-}" > "$STATE"; }

if ! aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  echo "Creating bucket $BUCKET ($REGION)"
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration LocationConstraint="$REGION" >/dev/null
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi
save

if [ -z "${DIST_ID:-}" ]; then
  OAC_NAME="shellfish-map-oac"
  OAC_ID=$(aws cloudfront list-origin-access-controls \
    --query "OriginAccessControlList.Items[?Name=='$OAC_NAME'].Id | [0]" --output text)
  if [ "$OAC_ID" = "None" ] || [ -z "$OAC_ID" ]; then
    OAC_ID=$(aws cloudfront create-origin-access-control --origin-access-control-config \
      "Name=$OAC_NAME,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3" \
      --query OriginAccessControl.Id --output text)
  fi

  ORIGIN="$BUCKET.s3.$REGION.amazonaws.com"
  CONFIG=$(cat <<JSON
{
  "CallerReference": "shellfish-map-$(date +%s)",
  "Comment": "Puget Sound shellfish map",
  "Enabled": true,
  "DefaultRootObject": "index.html",
  "PriceClass": "PriceClass_100",
  "HttpVersion": "http2and3",
  "IsIPV6Enabled": true,
  "Origins": { "Quantity": 1, "Items": [{
    "Id": "s3-site", "DomainName": "$ORIGIN",
    "S3OriginConfig": { "OriginAccessIdentity": "" },
    "OriginAccessControlId": "$OAC_ID"
  }]},
  "DefaultCacheBehavior": {
    "TargetOriginId": "s3-site",
    "ViewerProtocolPolicy": "redirect-to-https",
    "AllowedMethods": { "Quantity": 2, "Items": ["GET", "HEAD"], "CachedMethods": { "Quantity": 2, "Items": ["GET", "HEAD"] } },
    "Compress": true,
    "CachePolicyId": "$CACHING_OPTIMIZED",
    "ResponseHeadersPolicyId": "$SECURITY_HEADERS"
  }
}
JSON
)
  echo "Creating CloudFront distribution"
  read -r DIST_ID DOMAIN DIST_ARN < <(aws cloudfront create-distribution --distribution-config "$CONFIG" \
    --query 'Distribution.[Id,DomainName,ARN]' --output text)
  save

  aws s3api put-bucket-policy --bucket "$BUCKET" --policy "$(cat <<JSON
{ "Version": "2012-10-17", "Statement": [{
  "Sid": "CloudFrontOAC", "Effect": "Allow",
  "Principal": { "Service": "cloudfront.amazonaws.com" },
  "Action": "s3:GetObject",
  "Resource": "arn:aws:s3:::$BUCKET/*",
  "Condition": { "StringEquals": { "AWS:SourceArn": "$DIST_ARN" } }
}]}
JSON
)"
fi

echo "Uploading site to s3://$BUCKET"
for f in "${SITE_FILES[@]}"; do
  cache="public, max-age=300"
  case "$f" in
    *.html) type=text/html ;; *.js) type=application/javascript ;; *.css) type=text/css ;;
    *.svg) type=image/svg+xml ;; *.geojson) type=application/geo+json ;; *.json) type=application/json ;;
    *.jpg) type=image/jpeg; cache="public, max-age=86400" ;;
  esac
  case "$type" in image/jpeg) ctype=$type ;; *) ctype="$type; charset=utf-8" ;; esac
  aws s3 cp "$f" "s3://$BUCKET/$f" --content-type "$ctype" \
    --cache-control "$cache" --only-show-errors
done

aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths '/*' \
  --query Invalidation.Id --output text >/dev/null

echo "Done: https://$DOMAIN/"
echo "  deep links: https://$DOMAIN/#crab   https://$DOMAIN/#clams"
echo "  (a new distribution takes ~5 min to come up; check: aws cloudfront get-distribution --id $DIST_ID --query Distribution.Status)"
