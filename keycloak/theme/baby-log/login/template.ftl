<#-- Baby Log login layout: one centered shadcn-style card, mobile first. Same macro contract as the base theme. -->
<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="robots" content="noindex, nofollow">
    <title>${msg("loginTitle",(realm.displayName!''))}</title>
    <link rel="icon" href="${url.resourcesPath}/img/favicon.svg" type="image/svg+xml">
    <#if properties.styles?has_content>
        <#list properties.styles?split(' ') as style>
            <link href="${url.resourcesPath}/${style}" rel="stylesheet">
        </#list>
    </#if>
    <#if scripts??>
        <#list scripts as script>
            <script src="${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <script type="importmap">
        { "imports": { "rfc4648": "${url.resourcesCommonPath}/vendor/rfc4648/rfc4648.js" } }
    </script>
    <script type="module">
        import { startSessionPolling } from "${url.resourcesPath}/js/authChecker.js";
        startSessionPolling("${url.ssoLoginInOtherTabsUrl?no_esc}");
    </script>
    <#if authenticationSession??>
        <script type="module">
            import { checkAuthSession } from "${url.resourcesPath}/js/authChecker.js";
            checkAuthSession("${authenticationSession.authSessionIdHash}");
        </script>
    </#if>
</head>

<body class="bg-muted/40 dark:bg-background min-h-dvh ${bodyClass}" data-page-id="login-${pageId}">
<div class="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pt-8 pb-6 sm:justify-center sm:pt-6">
    <div class="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
        <span class="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-md">
            <svg xmlns="http://www.w3.org/2000/svg" class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M15 12h.01"/><path d="M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/><path d="M9 12h.01"/></svg>
        </span>
        ${kcSanitize(msg("loginTitleHtml",(realm.displayNameHtml!'')))?no_esc}
    </div>

    <main class="kc-card bg-card text-card-foreground grid gap-6 rounded-xl border px-5 py-6 shadow-sm sm:px-6">
        <header class="grid gap-1.5">
            <h1 id="kc-page-title" class="text-xl leading-tight font-semibold tracking-tight"><#nested "header"></h1>
            <#nested "description">
            <#if displayRequiredFields>
                <p class="text-muted-foreground text-sm">* ${msg("requiredFields")}</p>
            </#if>
        </header>

        <#if auth?has_content && auth.showUsername() && !auth.showResetCredentials()>
            <#nested "show-username">
            <div id="kc-username" class="bg-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-sm">
                <span id="kc-attempted-username" class="truncate font-medium">${auth.attemptedUsername}</span>
                <a id="reset-login" href="${url.loginRestartFlowUrl}" class="text-muted-foreground hover:text-foreground shrink-0 underline underline-offset-4">${msg("restartLoginTooltip")}</a>
            </div>
        </#if>

        <#-- App-initiated actions should not see warning messages about the need to complete the action during login. -->
        <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
            <div role="alert" class="kc-alert alert-${message.type}<#if message.type = 'error'> kc-alert-error</#if>">
                <#if message.type = 'success'>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/></svg>
                <#elseif message.type = 'error'>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
                <#elseif message.type = 'warning'>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
                <#else>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
                </#if>
                <span>${kcSanitize(message.summary)?no_esc}</span>
            </div>
        </#if>

        <div id="kc-content" class="grid gap-6">
            <#nested "form">

            <#if auth?has_content && auth.showTryAnotherWayLink()>
                <form id="kc-select-try-another-way-form" action="${url.loginAction}" method="post">
                    <input type="hidden" name="tryAnotherWay" value="on">
                    <button type="submit" class="kc-btn kc-btn-outline kc-btn-block">${msg("doTryAnotherWay")}</button>
                </form>
            </#if>

            <#nested "socialProviders">
        </div>

        <#if displayInfo>
            <div id="kc-info" class="text-muted-foreground border-t pt-5 text-center text-sm">
                <#nested "info">
            </div>
        </#if>
    </main>

    <#if realm.internationalizationEnabled && locale.supported?size gt 1>
        <nav class="text-muted-foreground mt-6 flex items-center justify-center gap-1 text-sm" aria-label="${msg("languages")}">
            <#list locale.supported as l>
                <a href="${l.url}" class="hover:text-foreground flex min-h-11 items-center rounded-md px-3<#if l.languageTag == locale.currentLanguageTag> text-foreground font-medium</#if>"<#if l.languageTag == locale.currentLanguageTag> aria-current="true"</#if>><#if l.languageTag == "ko">한국어<#elseif l.languageTag == "en">English<#else>${l.label}</#if></a>
            </#list>
        </nav>
    </#if>
</div>
</body>
</html>
</#macro>
