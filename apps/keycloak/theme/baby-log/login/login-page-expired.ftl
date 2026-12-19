<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
    <#if section = "header">
        ${msg("pageExpiredTitle")}
    <#elseif section = "form">
        <div class="grid gap-2">
            <a id="loginRestartLink" class="kc-btn kc-btn-primary kc-btn-block" href="${url.loginRestartFlowUrl}">${msg("pageExpiredRestart")}</a>
            <a id="loginContinueLink" class="kc-btn kc-btn-outline kc-btn-block" href="${url.loginAction}">${msg("pageExpiredContinue")}</a>
        </div>
    </#if>
</@layout.registrationLayout>
