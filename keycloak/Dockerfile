# Keycloak for Baby Log: the OAuth 2.1 authorization server behind the MCP connector.
ARG KC_IMAGE=quay.io/keycloak/keycloak:26.4
FROM ${KC_IMAGE} AS builder
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_HTTP_RELATIVE_PATH=/
RUN /opt/keycloak/bin/kc.sh build

FROM ${KC_IMAGE}
COPY --from=builder /opt/keycloak/ /opt/keycloak/
# Imported on first boot only (skipped when the realm already exists).
COPY baby-log-realm.json /opt/keycloak/data/import/baby-log-realm.json
ENV KC_HTTP_ENABLED=true \
    KC_PROXY_HEADERS=xforwarded
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized", "--import-realm"]
