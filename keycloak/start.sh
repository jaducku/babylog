#!/bin/bash
# Start Keycloak, then apply kc-sync once it is up. Keycloak keeps running if the sync fails.
/opt/keycloak/bin/kc.sh "$@" &
KC_PID=$!
trap 'kill -TERM "$KC_PID" 2>/dev/null; wait "$KC_PID"; exit $?' TERM INT
/opt/keycloak/bin/kc-sync || echo "[kc-sync] continuing without sync"
wait "$KC_PID"
