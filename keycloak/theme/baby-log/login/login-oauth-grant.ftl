<#import "template.ftl" as layout>
<@layout.registrationLayout bodyClass="oauth"; section>
    <#assign clientName = client.name?has_content?then(advancedMsg(client.name!""), client.clientId)>
    <#if section = "header">
        ${msg("oauthGrantTitle", clientName)}
    <#elseif section = "form">
        <div id="kc-oauth" class="grid gap-5">
            <div class="grid gap-3">
                <p class="text-sm font-medium">${msg("oauthGrantRequest")}</p>
                <#if oauth.clientScopesRequested??>
                    <ul class="bg-muted/50 grid gap-2 rounded-lg border p-4 text-sm">
                        <#list oauth.clientScopesRequested as clientScope>
                            <li class="flex items-start gap-2">
                                <svg xmlns="http://www.w3.org/2000/svg" class="text-muted-foreground mt-0.5 size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
                                <span>${advancedMsg(clientScope.consentScreenText)}<#if clientScope.dynamicScopeParameter??>: <b>${clientScope.dynamicScopeParameter}</b></#if></span>
                            </li>
                        </#list>
                    </ul>
                </#if>
            </div>
            <#if client.attributes.policyUri?? || client.attributes.tosUri??>
                <p class="text-muted-foreground text-sm">
                    ${msg("oauthGrantInformation", clientName)}
                    <#if client.attributes.tosUri??>${msg("oauthGrantReview")} <a href="${client.attributes.tosUri}" target="_blank" rel="noopener">${msg("oauthGrantTos")}</a></#if>
                    <#if client.attributes.policyUri??>${msg("oauthGrantReview")} <a href="${client.attributes.policyUri}" target="_blank" rel="noopener">${msg("oauthGrantPolicy")}</a></#if>
                </p>
            </#if>
            <form action="${url.oauthAction}" method="POST">
                <input type="hidden" name="code" value="${oauth.code}">
                <div class="kc-btn-row">
                    <button class="kc-btn kc-btn-outline order-2 sm:order-1" name="cancel" id="kc-cancel" type="submit">${msg("doNo")}</button>
                    <button class="kc-btn kc-btn-primary order-1 sm:order-2" name="accept" id="kc-login" type="submit">${msg("doYes")}</button>
                </div>
            </form>
        </div>
    </#if>
</@layout.registrationLayout>
