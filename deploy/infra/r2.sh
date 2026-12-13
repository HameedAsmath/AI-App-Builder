# Shared by backup.sh and restore.sh (sourced, not run).
# Gives an `rclone` command that talks to R2 with the Loveable app's key (R2_* in .env.backend),
# without the key ever appearing on a command line. Needs $WORK (a temp dir mounted at /data).

R2_SECRETS="${R2_ENV_FILE:-$(dirname "${BASH_SOURCE[0]}")/../loveable/.env.backend}"

# Value of KEY from the secrets file, without surrounding quotes or a Windows line ending
r2_val() { grep -m1 "^$1=" "$R2_SECRETS" | cut -d= -f2- | sed -e 's/\r$//' -e 's/^["'\'']//' -e 's/["'\'']$//'; }

R2_BUCKET="$(r2_val R2_BUCKET)"
R2_RCLONE_ENV="$(mktemp)"
chmod 600 "$R2_RCLONE_ENV"
cat > "$R2_RCLONE_ENV" <<ENV
RCLONE_CONFIG=/dev/null
RCLONE_CONFIG_R2_TYPE=s3
RCLONE_CONFIG_R2_PROVIDER=Cloudflare
RCLONE_CONFIG_R2_ENDPOINT=https://$(r2_val R2_ACCOUNT_ID).r2.cloudflarestorage.com
RCLONE_CONFIG_R2_ACCESS_KEY_ID=$(r2_val R2_ACCESS_KEY_ID)
RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=$(r2_val R2_SECRET_ACCESS_KEY)
RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
ENV

# Fail fast instead of retrying for minutes on a network or config problem
rclone() {
  docker run --rm --env-file "$R2_RCLONE_ENV" -v "$WORK:/data" rclone/rclone:1 "$@" \
    --contimeout 15s --timeout 60s --retries 3 --low-level-retries 3
}
