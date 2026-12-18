# Keycloak for Baby Log: the OAuth 2.1 authorization server behind the MCP connector.
ARG KC_IMAGE=quay.io/keycloak/keycloak:26.4

# kc-sync: applies realm settings on every start (the realm JSON only seeds the first boot).
FROM oven/bun:1 AS sync
WORKDIR /src
COPY sync/sync.ts .
RUN bun build --compile --target=bun-linux-x64-baseline sync.ts --outfile kc-sync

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
COPY --from=sync /src/kc-sync /opt/keycloak/bin/kc-sync
COPY start.sh /opt/keycloak/bin/start.sh
ENV KC_HTTP_ENABLED=true \
    KC_PROXY_HEADERS=xforwarded
ENTRYPOINT ["/opt/keycloak/bin/start.sh"]
CMD ["start", "--optimized", "--import-realm"]
