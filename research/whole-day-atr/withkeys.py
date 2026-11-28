"""Run a command with AQA's Alpaca keys in the environment only (fetched via the app's RPC, never printed or stored)."""
import os, re, sys, subprocess, requests
src = open(sorted(__import__('glob').glob('/home/claude/alpha-quant-analytics/app_v*.jsx'), key=lambda p: int(re.search(r'v(\d+)', p).group(1)))[-1]).read()
url = re.search(r"SB_URL\s*=\s*['\"]([^'\"]+)", src).group(1); key = re.search(r"SB_KEY\s*=\s*['\"]([^'\"]+)", src).group(1)
r = requests.post(f'{url}/rest/v1/rpc/get_app_client_keys', headers={'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}, data='{}', timeout=30); r.raise_for_status()
kv = {x['key']: x['value'] for x in r.json()}
env = dict(os.environ, APCA_API_KEY_ID=kv['alpaca_key'], APCA_API_SECRET_KEY=kv['alpaca_secret'], SB_URL=url, SB_PUBLISHABLE_KEY=key, SUPABASE_URL=url, SUPABASE_KEY=key)
if kv.get('polygon_api_key') or kv.get('polygon_key'): env['POLYGON_API_KEY'] = kv.get('polygon_api_key') or kv.get('polygon_key')
sys.exit(subprocess.run(sys.argv[1:], env=env).returncode)
