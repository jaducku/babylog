<#import "template.ftl" as layout>
<#import "user-profile-commons.ftl" as userProfileCommons>
<#import "register-commons.ftl" as registerCommons>
<#import "password-field.ftl" as pw>
<@layout.registrationLayout displayMessage=messagesPerField.exists('global') displayInfo=true; section>
    <#if section = "header">
        <#if messageHeader??>${kcSanitize(msg("${messageHeader}"))?no_esc}<#else>${msg("registerTitle")}</#if>
    <#elseif section = "description">
        <p class="text-muted-foreground text-[13px] break-keep">${msg("registerDescription")}</p>
    <#elseif section = "form">
        <form id="kc-register-form" class="kc-form" action="${url.registrationAction}" method="post">
            <#list profile.attributes as attribute>
                <#if attribute.name == 'locale'>
                    <#if realm.internationalizationEnabled && locale.currentLanguageTag?has_content>
                        <input type="hidden" id="locale" name="locale" value="${locale.currentLanguageTag}">
                    </#if>
                <#-- one name field: an optional last name stays off the form -->
                <#elseif !(attribute.name == 'lastName' && !attribute.required)>
                    <div class="kc-field">
                        <div class="kc-label-row">
                            <label for="${attribute.name}" class="kc-label">${advancedMsg(attribute.displayName!'')}</label><#if attribute.required>*</#if>
                        </div>
                        <@userProfileCommons.inputFieldByType attribute=attribute/>
                        <#if messagesPerField.existsError('${attribute.name}')>
                            <span id="input-error-${attribute.name}" class="kc-error" aria-live="polite">${kcSanitize(messagesPerField.get('${attribute.name}'))?no_esc}</span>
                        <#elseif attribute.name == 'firstName'>
                            <span class="kc-help">${msg("firstNameHelp")}</span>
                        </#if>
                    </div>
                    <#-- password fields right under the username, or the email when it is the username -->
                    <#if passwordRequired?? && (attribute.name == 'username' || (attribute.name == 'email' && realm.registrationEmailAsUsername))>
                        <@pw.field name="password" label=msg("password") autocomplete="new-password" errorKeys="password" required=true/>
                        <@pw.field name="password-confirm" label=msg("passwordConfirm") autocomplete="new-password" errorKeys="password-confirm" required=true/>
                    </#if>
                </#if>
            </#list>

            <@registerCommons.termsAcceptance/>

            <#if recaptchaRequired?? && (recaptchaVisible!false)>
                <div class="g-recaptcha" data-size="compact" data-sitekey="${recaptchaSiteKey}" data-action="${recaptchaAction}"></div>
            </#if>

            <button class="kc-btn kc-btn-primary kc-btn-block" type="submit">${msg("doRegister")}</button>
        </form>
        <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    <#elseif section = "info">
        <a href="${url.loginUrl}">${kcSanitize(msg("backToLogin"))?no_esc}</a>
    </#if>
</@layout.registrationLayout>
