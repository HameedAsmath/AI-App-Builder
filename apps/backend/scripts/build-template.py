"""Build our E2B sandbox template once: Next.js pre-installed, 2 GB RAM, dev server auto-started.

Run from apps/backend:  PYTHONPATH=. uv run python scripts/build_template.py
Re-run only when you change this file.
"""
from e2b import Template, wait_for_port

from app.lib.config import get_settings

template = (
    Template()
    .from_node_image("22")                 # Node 22 instead of the default image's Node 20
    .set_user("user")                      # files belong to the sandbox's normal user
    .set_workdir("/home/user")
    .run_cmd("npx --yes create-next-app@latest app --yes")  # npm install happens here, once
    # Next 16 blocks dev resources for non-localhost origins; allow our preview domain
    .run_cmd(
        "sed -i 's|const nextConfig: NextConfig = {|const nextConfig: NextConfig = {\\n  allowedDevOrigins: [\"*.e2b.app\"],|' app/next.config.ts"
    )
    .set_workdir("/home/user/app")
    # Every sandbox starts with the dev server already running on port 3000
    .set_start_cmd("npx next dev -H 0.0.0.0 -p 3000", wait_for_port(3000))
)

info = Template.build(
    template,
    alias="loveable-nextjs",  # the name we use in Sandbox.create(...)
    cpu_count=2,
    memory_mb=2048,
    api_key=get_settings().e2b_api_key,
    on_build_logs=lambda log: print(log, flush=True),
)
print("Built:", info)