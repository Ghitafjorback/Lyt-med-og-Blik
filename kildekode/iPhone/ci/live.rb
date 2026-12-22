require 'json'

def add_live(project, app)
  widget = project.new_target(:app_extension, 'LytLive', :ios, '16.4')
  group = project.main_group.new_group('LytLive', '../live')
  controls = group.new_file('Controls.swift')
  app.source_build_phase.add_file_reference(controls)
  [controls, group.new_file('LytLive.swift'),
   group.new_file('../modules/lyt/ios/ReaderAttributes.swift')].each do |ref|
    widget.source_build_phase.add_file_reference(ref)
    abort "Missing widget file #{ref.path}" unless ref.real_path.file?
  end
  widget.build_configurations.each do |config|
    config.build_settings.merge!(
      'PRODUCT_BUNDLE_IDENTIFIER' => ENV.fetch('BUNDLE_ID') + '.live',
      'PRODUCT_NAME' => 'LytLive',
      'APPLICATION_EXTENSION_API_ONLY' => 'YES',
      'INFOPLIST_FILE' => '../live/Info.plist',
      'CURRENT_PROJECT_VERSION' => ENV.fetch('GITHUB_RUN_NUMBER'),
      'MARKETING_VERSION' => JSON.parse(File.read('app.json')).fetch('expo').fetch('version'),
      'TARGETED_DEVICE_FAMILY' => '1',
      'IPHONEOS_DEPLOYMENT_TARGET' => '16.4',
      'SWIFT_VERSION' => '5.0',
      'SKIP_INSTALL' => 'YES',
      'LD_RUNPATH_SEARCH_PATHS' => '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks',
      'CODE_SIGN_STYLE' => 'Manual',
      'DEVELOPMENT_TEAM' => ENV.fetch('TEAM_ID'),
      'CODE_SIGN_IDENTITY' => 'Apple Distribution',
      'CODE_SIGN_IDENTITY[sdk=iphoneos*]' => 'Apple Distribution',
      'PROVISIONING_PROFILE_SPECIFIER' => ENV.fetch('LIVE_PROFILE_NAME')
    )
  end
  app.add_dependency(widget)
  phase = app.new_copy_files_build_phase('Embed App Extensions')
  phase.dst_subfolder_spec = '13'
  phase.add_file_reference(widget.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
  app.build_phases.move(phase, app.build_phases.index(app.source_build_phase))
end
