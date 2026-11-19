from functools import lru_cache

import boto3
from botocore.exceptions import ClientError

from app.lib.config import get_settings


@lru_cache
def _client():
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=f"https://{s.r2_account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=s.r2_access_key_id,
        aws_secret_access_key=s.r2_secret_access_key,
        region_name="auto",  # R2 doesn't use AWS regions
    )


def _key(project_id) -> str:
    return f"projects/{project_id}/repo.bundle"


def put_bundle(project_id, data: bytes) -> None:
    _client().put_object(Bucket=get_settings().r2_bucket, Key=_key(project_id), Body=data)


def get_bundle(project_id) -> bytes | None:
    try:
        obj = _client().get_object(Bucket=get_settings().r2_bucket, Key=_key(project_id))
        return obj["Body"].read()
    except ClientError as e:
        if e.response["Error"]["Code"] in ("NoSuchKey", "404"):
            return None
        raise