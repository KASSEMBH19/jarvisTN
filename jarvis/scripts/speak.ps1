param(
  [Parameter(Mandatory = $true)]
  [string]$TextBase64
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$french = $synth.GetInstalledVoices() | Where-Object {
  $_.Enabled -and $_.VoiceInfo.Culture.Name -like "fr*"
} | Select-Object -First 1
if ($french) {
  $synth.SelectVoice($french.VoiceInfo.Name)
}
$synth.Rate = 0
$text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TextBase64))
$synth.Speak($text)
