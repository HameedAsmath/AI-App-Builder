#!/usr/bin/env bash
# Create a database + user for one app in the shared Postgres.
# Usage:  ./create-db.sh <name> <password>      (e.g. ./create-db.sh loveable "$(openssl rand -hex 24)")
set -euo pipefail
name="${1:?usage: create-db.sh <name> <password>}"
password="${2:?usage: create-db.sh <name> <password>}"
cd "$(dirname "$0")"

docker compose exec -T postgres psql -U admin -v ON_ERROR_STOP=1 \
  -v name="$name" -v password="$password" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'name', :'password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'name') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'name', :'name')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'name') \gexec
SQL
echo "Database '$name' is ready."
