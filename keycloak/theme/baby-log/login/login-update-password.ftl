<#import "template.ftl" as layout>
<#import "password-field.ftl" as pw>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('password','password-confirm'); section>
    <#if section = "header">
        ${msg("updatePasswordTitle")}
    <#elseif section = "form">
        <form id="kc-passwd-update-form" class="kc-form" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post">
            <@pw.field name="password-new" label=msg("passwordNew") autocomplete="new-password" errorKeys="password" autofocus=true/>
            <#if messagesPerField.existsError('password')>
                <span id="input-error-password" class="kc-error -mt-3" aria-live="polite">${kcSanitize(messagesPerField.get('password'))?no_esc}</span>
            </#if>
            <@pw.field name="password-confirm" label=msg("passwordConfirm") autocomplete="new-password" errorKeys="password-confirm"/>

            <label class="kc-check">
                <input type="checkbox" id="logout-sessions" name="logout-sessions" value="on">
                ${msg("logoutOtherSessions")}
            </label>

            <#if isAppInitiatedAction??>
                <div class="kc-btn-row">
                    <button class="kc-btn kc-btn-outline order-2 sm:order-1" type="submit" name="cancel-aia" value="true">${msg("doCancel")}</button>
                    <button class="kc-btn kc-btn-primary order-1 sm:order-2" name="login" type="submit">${msg("doSubmit")}</button>
                </div>
            <#else>
                <button class="kc-btn kc-btn-primary kc-btn-block" name="login" type="submit">${msg("doSubmit")}</button>
            </#if>
        </form>
        <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    </#if>
</@layout.registrationLayout>
