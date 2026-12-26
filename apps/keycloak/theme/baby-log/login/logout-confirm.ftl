<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
    <#if section = "header">
        ${msg("logoutConfirmTitle")}
    <#elseif section = "description">
        <p class="text-muted-foreground text-[13px] break-keep">${msg("logoutConfirmHeader")}</p>
    <#elseif section = "form">
        <form id="kc-logout-confirm" class="grid gap-2" action="${url.logoutConfirmAction}" onsubmit="confirmLogout.disabled = true; return true;" method="POST">
            <input type="hidden" name="session_code" value="${logoutConfirm.code}">
            <button class="kc-btn kc-btn-primary kc-btn-block" name="confirmLogout" id="kc-logout" type="submit">${msg("doLogout")}</button>
            <#if !logoutConfirm.skipLink && (client.baseUrl)?has_content>
                <a class="kc-btn kc-btn-outline kc-btn-block" href="${client.baseUrl}">${kcSanitize(msg("backToApplication"))?no_esc}</a>
            </#if>
        </form>
    </#if>
</@layout.registrationLayout>
