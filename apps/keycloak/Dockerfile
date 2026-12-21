# Keycloak for Baby Log: the OAuth 2.1 authorization server behind the MCP connector.
ARG KC_IMAGE=quay.io/keycloak/keycloak:26.4

# Entrypoint (src/start.ts): starts Keycloak, then applies the realm settings (src/sync.ts, kc-sync)
# on every start (the realm JSON only seeds the first boot). One standalone binary built with Bun.
FROM oven/bun:1 AS entrypoint
WORKDIR /src
COPY src/start.ts src/sync.ts ./
RUN bun build --compile --target=bun-linux-x64-baseline start.ts --outfile kc-start

FROM ${KC_IMAGE} AS builder
COPY theme/baby-log /opt/keycloak/themes/baby-log
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_HTTP_RELATIVE_PATH=/
RUN /opt/keycloak/bin/kc.sh build

FROM ${KC_IMAGE}
COPY --from=builder /opt/keycloak/ /opt/keycloak/
# Imported on first boot only (skipped when the realm already exists).
COPY baby-log-realm.json /opt/keycloak/data/import/baby-log-realm.json
COPY --from=entrypoint /src/kc-start /opt/keycloak/bin/kc-start
# Memory: one instance, so a local cache (no cluster discovery). The default heap is 70% of the
# container limit, which on Railway is far more than one small realm needs; cap it, give memory back
# when idle (G1 periodic GC) and use the C1 compiler only (smaller code cache, fine at this traffic).
ENV KC_HTTP_ENABLED=true \
    KC_PROXY_HEADERS=xforwarded \
    KC_CACHE=local \
    JAVA_OPTS_KC_HEAP="-Xms48m -Xmx256m -XX:MinHeapFreeRatio=10 -XX:MaxHeapFreeRatio=30 -XX:G1PeriodicGCInterval=15000 -XX:ReservedCodeCacheSize=64m -XX:TieredStopAtLevel=1"
ENTRYPOINT ["/opt/keycloak/bin/kc-start"]
CMD ["start", "--optimized", "--import-realm"]
