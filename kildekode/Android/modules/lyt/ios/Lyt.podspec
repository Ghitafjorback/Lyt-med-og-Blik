Pod::Spec.new do |s|
  s.name = 'Lyt'
  s.version = '0.1.0'
  s.summary = 'Local subtitle reader'
  s.author = 'Ghita Maria Fjorback'
  s.license = { :type => 'GPL-3.0-or-later', :file => '../../../LICENSE' }
  s.homepage = 'https://github.com/Ghitafjorback/Lyt-med-og-Blik'
  s.source = { :git => '' }
  s.platform = :ios, '16.4'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.resources = ['Lyt.bundle']
  s.frameworks = 'Vision', 'NaturalLanguage', 'AVFoundation', 'Network', 'NetworkExtension', 'Security'
  s.swift_version = '5.9'
end
