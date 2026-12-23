#!/usr/bin/env bash
# Run as root on the existing systemd host. Never write into a server checkout.
set -Eeuo pipefail
release=${1:?}
sha=${2:?}
run=${3:?}
exec 9>/run/lock/se7en-deploy.lock
flock -w 480 9
state=/opt/se7en/frontend.run
if [[ -f $state ]] && (( run <= $(cat "$state") )); then echo 'Already superseded'; exit 0; fi
test -s "$release/dist/index.html"
test -s "$release/dist/sw.js"

# Discover the active Nginx prefix instead of assuming the default nginx.service.
conf=$(systemctl show se7en-frontend -p ExecStart --value | grep -oE '/opt/se7en/releases/[^ ]+/nginx/nginx\.conf' | head -1)
spa=${conf%/*}/spa.locations.conf
host=$(awk '$1 == "server_name" {gsub(/;/, "", $2); print $2; exit}' "$conf")
[[ -n $host && $(grep -c '^root /opt/se7en/releases/[^;]*/dist;$' "$spa") == 1 ]]
cp "$spa" "$release/previous.conf"
reload() {
  runuser -u ubuntu -- nginx -t -c "$conf" -e stderr && systemctl reload se7en-frontend
}
rollback() {
  trap - ERR HUP INT TERM
  echo 'Restoring previous Nginx root' >&2
  cp "$release/previous.conf" "$spa.rollback"
  mv -f "$spa.rollback" "$spa"
  reload
  exit 1
}
trap rollback ERR HUP INT TERM
sed "s|^root /opt/se7en/releases/[^;]*/dist;$|root $release/dist;|" "$spa" > "$spa.next"
chmod 644 "$spa.next"
mv -f "$spa.next" "$spa"
reload
verify() {
  local asset
  for asset in index.html sw.js; do
    curl -fsS --noproxy '*' --max-time 3 --resolve "$host:8001:127.0.0.1" \
      "https://$host:8001/$asset" | cmp -s - "$release/dist/$asset" || return 1
  done
}
for _ in {1..10}; do
  if verify; then break; fi
  sleep 1
done
verify
echo "$run" > "$state.next"
mv -f "$state.next" "$state"
trap - ERR HUP INT TERM
echo "Frontend $sha healthy"
