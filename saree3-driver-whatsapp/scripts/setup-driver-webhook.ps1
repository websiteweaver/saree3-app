# Connects the online driver application form (Jotform) to SAREE3's WhatsApp.
# Run once from the saree3-app folder:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-driver-webhook.ps1
# It makes a random key, saves it in Supabase as JOTFORM_WEBHOOK_KEY, deploys the
# function, and copies the webhook link to the clipboard (it never prints the key).

$REF = "ymtjhwfchmntoqfumntr"
$chars = (48..57) + (65..90) + (97..122)
$KEY = -join (1..40 | ForEach-Object { [char]($chars | Get-Random) })

npx supabase secrets set "JOTFORM_WEBHOOK_KEY=$KEY" --project-ref $REF
npx supabase functions deploy driver-application --no-verify-jwt --project-ref $REF

Set-Clipboard -Value "https://$REF.supabase.co/functions/v1/driver-application?key=$KEY"
$KEY = $null
Write-Host ""
Write-Host "Done. The webhook link is copied to your clipboard." -ForegroundColor Green
Write-Host "Jotform -> the driver form -> Settings -> Integrations -> WebHooks -> paste it (Ctrl+V) -> Complete Integration."
Write-Host "Don't paste it in a chat or a screenshot."
