$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech

function Get-Engine {
  $installed = @(
    [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  )
  foreach ($name in @("fr-FR", "en-US")) {
    $match = $installed | Where-Object { $_.Culture.Name -eq $name } | Select-Object -First 1
    if ($match) {
      return New-Object System.Speech.Recognition.SpeechRecognitionEngine($match)
    }
  }
  if ($installed.Count -gt 0) {
    return New-Object System.Speech.Recognition.SpeechRecognitionEngine($installed[0])
  }
  throw "Aucun moteur de reconnaissance vocale n'est installé."
}

function New-WakeGrammar([System.Globalization.CultureInfo]$Culture) {
  $choices = New-Object System.Speech.Recognition.Choices
  foreach ($phrase in @("hey jarvis", "ok jarvis", "jarvis")) {
    try { [void]$choices.Add($phrase) } catch { }
  }
  $builder = [System.Speech.Recognition.GrammarBuilder]::new()
  $builder.Culture = $Culture
  $builder.Append($choices)
  return [System.Speech.Recognition.Grammar]::new($builder)
}

$engine = Get-Engine
$engine.SetInputToDefaultAudioDevice()
function Emit([string]$Line) {
  [Console]::Out.WriteLine($Line)
  [Console]::Out.Flush()
}
Emit ("READY " + $engine.RecognizerInfo.Culture.Name)

while ($true) {
  $engine.UnloadAllGrammars()
  $engine.LoadGrammar((New-WakeGrammar $engine.RecognizerInfo.Culture))
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(30)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(0)
  $wake = $engine.Recognize()
  if (-not $wake -or $wake.Confidence -lt 0.55) { continue }
  Emit "WAKE"
  Add-Type -AssemblyName System.Speech
  $prompt = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $french = $prompt.GetInstalledVoices() | Where-Object {
    $_.Enabled -and $_.VoiceInfo.Culture.Name -like "fr*"
  } | Select-Object -First 1
  if ($french) { $prompt.SelectVoice($french.VoiceInfo.Name) }
  $prompt.Speak("Oui ?")

  $engine.UnloadAllGrammars()
  try {
    $dictation = New-Object System.Speech.Recognition.DictationGrammar
    $engine.LoadGrammar($dictation)
  } catch {
    Emit "ERROR dictation"
    continue
  }
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(2)
  $heard = $engine.Recognize()
  if ($heard -and $heard.Text) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($heard.Text)
    Emit ("HEARD " + [Convert]::ToBase64String($bytes))
  } else {
    Emit "EMPTY"
  }
}
