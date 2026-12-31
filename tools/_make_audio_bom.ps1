# 用系统 TTS（Microsoft Huihui，zh-CN）生成操作语音，输出到 client/assets/audio
Add-Type -AssemblyName System.Speech
$outDir = 'D:\develop\澧县狂欢麻将\client\assets\audio'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$lines = @(
    @{ name = 'chi';  text = '吃';   rate = 2 },
    @{ name = 'peng'; text = '碰';   rate = 2 },
    @{ name = 'gang'; text = '杠';   rate = 2 },
    @{ name = 'hu';   text = '胡了'; rate = 1 },
    @{ name = 'zimo'; text = '自摸'; rate = 1 },
    @{ name = 'bu';   text = '补';   rate = 2 },
    @{ name = 'guo';  text = '过';   rate = 2 }
)

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice('Microsoft Huihui Desktop')

foreach ($l in $lines) {
    $path = Join-Path $outDir ($l.name + '.wav')
    $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
    $synth.Rate = $l.rate
    $synth.SetOutputToWaveFile($path, $fmt)
    $synth.Speak($l.text)
}
$synth.SetOutputToNull()
$synth.Dispose()
Get-ChildItem $outDir | Select-Object Name, Length | Format-Table -AutoSize
