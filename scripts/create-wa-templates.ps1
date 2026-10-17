# Creates the SAREE3 WhatsApp templates (8 messages x Arabic + English)
# on the WhatsApp Business Account. Every number in that account uses them.
# Safe to run again: templates that already exist are skipped.
# Run once from the saree3-app folder:
#   powershell -ExecutionPolicy Bypass -File scripts\create-wa-templates.ps1
# The token is read from the clipboard, so it never shows on screen or lands in history.
# Generated from supabase/functions/_shared/wa-templates.ts.

# Windows PowerShell 5 may not use TLS 1.2 by default; Meta requires it.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$WABA = (Read-Host "WhatsApp Business Account ID").Trim()
# The token is read from the clipboard, never typed or shown: Ctrl+V does not
# paste into a hidden PowerShell prompt, and a visible one ends up in screenshots.
# -AsSecureString so that anything pasted here by habit shows only as ***.
Read-Host "Copy the system user token (Ctrl+C), then just press Enter - don't paste it here" -AsSecureString | Out-Null
$TOKEN = ("" + (Get-Clipboard -Raw)).Trim()
Set-Clipboard -Value " "
if ($TOKEN -notmatch '^EAA[A-Za-z0-9]{50,}$') {
  Write-Host "That doesn't look like a system user token (it should start with EAA). Copy it again and re-run." -ForegroundColor Red
  $TOKEN = $null; exit 1
}
Write-Host ("Token read from clipboard (" + $TOKEN.Length + " characters). Clipboard cleared.") -ForegroundColor DarkGray

$templates = @'
{"name":"saree3_order_assigned","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u0645\u0631\u062d\u0628\u0627 {{1}} \ud83d\udc4b\n\u0639\u0646\u062f\u0643 \u062a\u0648\u0635\u064a\u0644\u0629 \u0645\u0646 {{2}} \u0645\u0639 \u0633\u0631\u064a\u0639.\n\u0627\u0644\u0643\u0627\u0628\u062a\u0646 {{3}} \u0627\u0633\u062a\u0644\u0645 \u0627\u0644\u0637\u0644\u0628 \u0648\u0647\u0648 \u0628\u0627\u0644\u0637\u0631\u064a\u0642.\n\u062a\u0627\u0628\u0639 \u0627\u0644\u062a\u0648\u0635\u064a\u0644\u0629: {{4}}\n\u0628\u062f\u0643 \u062a\u0642\u0648\u0644 \u0634\u064a \u0644\u0644\u0643\u0627\u0628\u062a\u0646\u061f \u0631\u062f\u0651 \u0639\u0644\u0649 \u0647\u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0648\u0645\u0646\u0648\u0635\u0651\u0644\u0648 \u0643\u0644\u0627\u0645\u0643.","example":{"body_text":[["\u0631\u0627\u0645\u064a","\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627","\u0639\u0644\u064a","https://saree3-app.com/track.html?t=abc123"]]}}]}
{"name":"saree3_order_assigned","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Hi {{1}} \ud83d\udc4b\nYou have a delivery from {{2}} with SAREE3.\nCaptain {{3}} accepted it and is on the way.\nTrack it: {{4}}\nNeed to tell the captain something? Reply to this message and we will pass it on.","example":{"body_text":[["Rami","Pizza Roma","Ali","https://saree3-app.com/track.html?t=abc123"]]}}]}
{"name":"saree3_order_on_the_way","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u0645\u0631\u062d\u0628\u0627 {{1}}\u060c \u0627\u0644\u0643\u0627\u0628\u062a\u0646 {{2}} \u0627\u0633\u062a\u0644\u0645 \u063a\u0631\u0636\u0643 \u0645\u0646 {{3}} \u0648\u062c\u0627\u064a\u064a \u0644\u0639\u0646\u062f\u0643 \ud83c\udfcd\ufe0f\n\u0627\u0644\u0645\u0628\u0644\u063a \u0639\u0646\u062f \u0627\u0644\u062a\u0633\u0644\u064a\u0645: {{4}}\n\u062a\u0627\u0628\u0639 \u0627\u0644\u062a\u0648\u0635\u064a\u0644\u0629: {{5}}\n\u0634\u0643\u0631\u0627\u064b \u0644\u0623\u0646\u0643 \u0627\u062e\u062a\u0631\u062a \u0633\u0631\u064a\u0639.","example":{"body_text":[["\u0631\u0627\u0645\u064a","\u0639\u0644\u064a","\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627","300,000 \u0644.\u0644","https://saree3-app.com/track.html?t=abc123"]]}}]}
{"name":"saree3_order_on_the_way","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Hi {{1}}, captain {{2}} picked up your item from {{3}} and is heading to you \ud83c\udfcd\ufe0f\nDue on delivery: {{4}}\nTrack it: {{5}}\nThanks for choosing SAREE3.","example":{"body_text":[["Rami","Ali","Pizza Roma","300,000 LBP","https://saree3-app.com/track.html?t=abc123"]]}}]}
{"name":"saree3_order_delivered","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u062a\u0645 \u062a\u0633\u0644\u064a\u0645 \u062a\u0648\u0635\u064a\u0644\u062a\u0643 \u0645\u0646 {{1}} \u2705 \u0634\u0643\u0631\u0627\u064b \u0644\u0623\u0646\u0643 \u0627\u062e\u062a\u0631\u062a \u0633\u0631\u064a\u0639.\n\u0628\u062f\u0643 \u064a\u0648\u0635\u0644\u0643 \u0639\u0631\u0648\u0636 \u0648\u062e\u0635\u0648\u0645\u0627\u062a \u0633\u0631\u064a\u0639 \u0639\u0644\u0649 \u0648\u0627\u062a\u0633\u0627\u0628\u061f \u0631\u062f\u0651 \u0628\u0640 \u00ab\u0646\u0639\u0645\u00bb.","example":{"body_text":[["\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627"]]}}]}
{"name":"saree3_order_delivered","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Your delivery from {{1}} was handed over \u2705 Thanks for choosing SAREE3.\nWant SAREE3 offers and discounts on WhatsApp? Reply \"YES\".","example":{"body_text":[["Pizza Roma"]]}}]}
{"name":"saree3_order_delivered_thanks","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u062a\u0645 \u062a\u0633\u0644\u064a\u0645 \u062a\u0648\u0635\u064a\u0644\u062a\u0643 \u0645\u0646 {{1}} \u2705 \u0634\u0643\u0631\u0627\u064b \u0644\u0623\u0646\u0643 \u0627\u062e\u062a\u0631\u062a \u0633\u0631\u064a\u0639.","example":{"body_text":[["\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627"]]}}]}
{"name":"saree3_order_delivered_thanks","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Your delivery from {{1}} was handed over \u2705 Thanks for choosing SAREE3.","example":{"body_text":[["Pizza Roma"]]}}]}
{"name":"saree3_order_cancelled","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u0645\u0631\u062d\u0628\u0627 {{1}}\u060c \u0627\u0646\u0644\u063a\u062a \u0627\u0644\u062a\u0648\u0635\u064a\u0644\u0629 \u0645\u0646 {{2}}. \u0644\u0623\u064a \u0633\u0624\u0627\u0644 \u0631\u062f\u0651 \u0639\u0644\u0649 \u0647\u0627\u0644\u0631\u0633\u0627\u0644\u0629.","example":{"body_text":[["\u0631\u0627\u0645\u064a","\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627"]]}}]}
{"name":"saree3_order_cancelled","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Hi {{1}}, the delivery from {{2}} was cancelled. Reply to this message if you have any questions.","example":{"body_text":[["Rami","Pizza Roma"]]}}]}
{"name":"saree3_captain_message","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u0631\u0633\u0627\u0644\u0629 \u0645\u0646 \u0643\u0627\u0628\u062a\u0646 \u0633\u0631\u064a\u0639 \u0628\u062e\u0635\u0648\u0635 \u062a\u0648\u0635\u064a\u0644\u062a\u0643 \u0645\u0646 {{1}}:\n\u00ab{{2}}\u00bb\n\u0631\u062f\u0651 \u0639\u0644\u0649 \u0647\u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0648\u0645\u0646\u0648\u0635\u0651\u0644 \u062c\u0648\u0627\u0628\u0643 \u0644\u0644\u0643\u0627\u0628\u062a\u0646.","example":{"body_text":[["\u0628\u064a\u062a\u0632\u0627 \u0631\u0648\u0645\u0627","\u0623\u0646\u0627 \u062a\u062d\u062a \u0627\u0644\u0628\u0646\u0627\u064a\u0629\u060c \u0641\u064a\u0643 \u062a\u0646\u0632\u0644\u061f"]]}}]}
{"name":"saree3_captain_message","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"Message from your SAREE3 captain about your delivery from {{1}}:\n\"{{2}}\"\nReply to this message and we will pass your answer to the captain.","example":{"body_text":[["Pizza Roma","I'm downstairs, can you come down?"]]}}]}
{"name":"saree3_offer","language":"ar","category":"MARKETING","components":[{"type":"BODY","text":"\u0645\u0631\u062d\u0628\u0627 {{1}} \ud83c\udf81\n{{2}}\n\u0627\u0637\u0644\u0628 \u0645\u0646 \u062a\u0637\u0628\u064a\u0642 \u0633\u0631\u064a\u0639: {{3}}\n\u0644\u0648\u0642\u0641 \u0627\u0644\u0639\u0631\u0648\u0636 \u0631\u062f\u0651 \u0628\u0640 \u00ab\u0648\u0642\u0641\u00bb.","example":{"body_text":[["\u0631\u0627\u0645\u064a","\u062e\u0635\u0645 20% \u0639\u0644\u0649 \u0643\u0644 \u0627\u0644\u062a\u0648\u0635\u064a\u0644\u0627\u062a \u0647\u0627\u0644\u0648\u064a\u0643\u0646\u062f","https://saree3-app.com"]]}}]}
{"name":"saree3_offer","language":"en","category":"MARKETING","components":[{"type":"BODY","text":"Hi {{1}} \ud83c\udf81\n{{2}}\nOrder in the SAREE3 app: {{3}}\nTo stop offers, reply \"STOP\".","example":{"body_text":[["Rami","20% off every delivery this weekend","https://saree3-app.com"]]}}]}
{"name":"saree3_driver_application","language":"ar","category":"UTILITY","components":[{"type":"BODY","text":"\u0637\u0644\u0628 \u0633\u0627\u0626\u0642 \u062c\u062f\u064a\u062f \u0639\u0644\u0649 \u0627\u0633\u062a\u0645\u0627\u0631\u0629 \u0633\u0631\u064a\u0639 \ud83c\udfcd\ufe0f\n\u0627\u0644\u0627\u0633\u0645: {{1}}\n\u0627\u0644\u0647\u0627\u062a\u0641: {{2}}\n\u0627\u0644\u0631\u062e\u0635\u0629: {{3}}\n\u0627\u0644\u062f\u0631\u0627\u062c\u0629: {{4}}\n\u0627\u0644\u062f\u0648\u0627\u0645: {{5}}\n\u0627\u0644\u0637\u0644\u0628 \u0643\u0627\u0645\u0644 \u0645\u0639 \u0627\u0644\u0635\u0648\u0631: {{6}}\n\u0648\u0635\u0644\u062a \u0646\u0633\u062e\u0629 \u0643\u0645\u0627\u0646 \u0639\u0644\u0649 \u0627\u0644\u0628\u0631\u064a\u062f appsaree3@gmail.com.","example":{"body_text":[["\u0639\u0644\u064a \u062d\u0633\u0646","(961) 81234567","\u062f\u0631\u0627\u062c\u0629 \u0646\u0627\u0631\u064a\u0629 \u00b7 \u062a\u0646\u062a\u0647\u064a 2028-01-01","\u0633\u0643\u0648\u062a\u0631 \u00b7 Honda \u00b7 2019 \u00b7 \u0644\u0648\u062d\u0629 123456","\u0627\u0644\u0627\u062b\u0646\u064a\u0646\u060c \u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621 \u00b7 08:00\u201318:00","https://www.jotform.com/inbox/262744996791073/6400000000000000000"]]}}]}
{"name":"saree3_driver_application","language":"en","category":"UTILITY","components":[{"type":"BODY","text":"New driver application on the SAREE3 form \ud83c\udfcd\ufe0f\nName: {{1}}\nPhone: {{2}}\nLicence: {{3}}\nMotorcycle: {{4}}\nAvailability: {{5}}\nFull application with photos: {{6}}\nA copy was also emailed to appsaree3@gmail.com.","example":{"body_text":[["Ali Hassan","(961) 81234567","Motorcycle \u00b7 expires 2028-01-01","Scooter \u00b7 Honda \u00b7 2019 \u00b7 plate 123456","Mon, Tue \u00b7 08:00\u201318:00","https://www.jotform.com/inbox/262744996791073/6400000000000000000"]]}}]}
'@ -split "\r?\n" | Where-Object { $_.Trim() }

foreach ($json in $templates) {
  $tpl = $json | ConvertFrom-Json
  $label = "$($tpl.name) [$($tpl.language)]"
  try {
    $r = Invoke-RestMethod -Method Post -Uri "https://graph.facebook.com/v25.0/$WABA/message_templates" -Headers @{ Authorization = "Bearer $TOKEN" } -ContentType "application/json" -Body $json
    Write-Host ("OK      " + $label + "  ->  " + $r.status) -ForegroundColor Green
  } catch {
    # Meta's own answer when there is one, otherwise the connection error itself.
    $msg = "" + $_.ErrorDetails.Message
    if (-not $msg -and $_.Exception.Response) {
      # Windows PowerShell 5 sometimes leaves ErrorDetails empty; read Meta's answer directly.
      try {
        $stream = $_.Exception.Response.GetResponseStream(); try { $stream.Position = 0 } catch {}
        $msg = (New-Object System.IO.StreamReader($stream)).ReadToEnd()
      } catch {}
    }
    if ($msg) {
      try { $e = (ConvertFrom-Json -InputObject $msg).error; if ($e) { $msg = "$($e.error_user_msg) $($e.message)".Trim() } } catch {}
    } else {
      $msg = "" + $_.Exception.Message
    }
    if ($msg -match 'already exists') { Write-Host ("EXISTS  " + $label + "  (already created, skipped)") -ForegroundColor Yellow }
    else { Write-Host ("FAILED  " + $label + "  ->  " + $msg) -ForegroundColor Red }
  }
}
$TOKEN = $null
Write-Host "Done. Check WhatsApp Manager -> Message templates (Pending turns Active once Meta approves)."
