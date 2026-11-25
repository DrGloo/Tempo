Pod::Spec.new do |s|
  s.name = 'TempoVoiceTranscription'
  s.version = '1.0.0'
  s.summary = 'Local recording conversion for Tempo dictation.'
  s.author = 'Tempo'
  s.homepage = 'https://tempo.example'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.frameworks = 'AudioToolbox'
end
