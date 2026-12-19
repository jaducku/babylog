<#-- One password input with the show/hide toggle, as on the login page. -->
<#macro field name label autocomplete errorKeys autofocus=false required=false>
    <div class="kc-field">
        <div class="kc-label-row">
            <label for="${name}" class="kc-label text-foreground">${label}</label><#if required>*</#if>
        </div>
        <div class="kc-input-group" dir="ltr">
            <input type="password" id="${name}" name="${name}" class="kc-input" autocomplete="${autocomplete}"<#if autofocus> autofocus</#if>
                   aria-invalid="<#if messagesPerField.existsError(errorKeys)>true</#if>">
            <button class="kc-pw-toggle" type="button" aria-label="${msg('showPassword')}" aria-controls="${name}" data-password-toggle
                    data-icon-show="kc-icon-eye" data-icon-hide="kc-icon-eye-off"
                    data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
                <i class="kc-icon-eye" aria-hidden="true"></i>
            </button>
        </div>
        <#if messagesPerField.existsError(name)>
            <span id="input-error-${name}" class="kc-error" aria-live="polite">${kcSanitize(messagesPerField.get(name))?no_esc}</span>
        </#if>
    </div>
</#macro>
