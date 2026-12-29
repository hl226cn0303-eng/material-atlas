require 'json'
require 'time'

module MaterialAtlasBridge
  DIR = File.join(ENV['TEMP'] || ENV['TMP'] || '.', 'material-atlas-sketchup-bridge')
  POLL_SECONDS = 1.0

  def self.ensure_dir
    Dir.mkdir(DIR) unless Dir.exist?(DIR)
  end

  def self.write_json(path, value)
    File.open(path, 'w') { |f| f.write(JSON.generate(value)) }
  end

  def self.log(message)
    ensure_dir
    File.open(File.join(DIR, 'bridge.log'), 'a') do |f|
      f.puts(Time.now.utc.iso8601 + ' ' + message.to_s[0, 500])
    end
  rescue
  end

  def self.heartbeat
    ensure_dir
    write_json(File.join(DIR, 'heartbeat.json'), {
      'version' => '1.0.0',
      'updatedAt' => Time.now.utc.iso8601
    })
  rescue
  end

  def self.safe_name(value, fallback)
    name = value.to_s.strip
    name = fallback if name.empty?
    name.gsub(/[\\\/:*?"<>|]/, '_')[0, 100]
  end

  def self.pt(x, y, z)
    Geom::Point3d.new(x.to_f * 0.03937007874015748, y.to_f * 0.03937007874015748, z.to_f * 0.03937007874015748)
  end

  def self.color_for(component)
    key = (component['materialId'].to_s + component['name'].to_s).downcase
    return [208, 58, 74] if key.include?('red') || key.include?('红') || key.include?('橙')
    return [168, 112, 62] if key.include?('wood') || key.include?('木')
    return [45, 45, 48] if key.include?('metal') || key.include?('金属') || key.include?('黑')
    return [120, 170, 190] if key.include?('glass') || key.include?('玻璃')
    return [190, 185, 175] if key.include?('tile') || key.include?('砖') || key.include?('石') || key.include?('stone')
    [180, 180, 175]
  end

  def self.material(name, color)
    model = Sketchup.active_model
    material = model.materials[name] || model.materials.add(name)
    material.color = Sketchup::Color.new(*color)
    material
  end

  def self.add_component(entities, component, index)
    dims = component['dimensions'] || {}
    width = [dims['width'].to_f, 100.0].max
    length = [dims['length'].to_f, 100.0].max
    height = [dims['height'].to_f, 20.0].max
    quantity = [[component['quantity'].to_i, 1].max, 9999].min
    name = safe_name(component['name'], '构件 ' + (index + 1).to_s)
    mat = material('材境_' + name, color_for(component))
    quantity.times do |i|
      x = (i % 5) * (width + 150.0)
      y = (i / 5) * (length + 150.0)
      group = entities.add_group
      group.name = name + '_' + (i + 1).to_s
      face = group.entities.add_face([pt(x, y, 0), pt(x + width, y, 0), pt(x + width, y + length, 0), pt(x, y + length, 0)])
      face.pushpull(height * 0.03937007874015748) if face
      group.material = mat
    end
  end

  def self.build(request)
    Sketchup.file_new
    model = Sketchup.active_model
    model.start_operation('材境：修改后图生成 SketchUp 模型', true)
    entities = model.active_entities
    floor = material('材境_基准地面', [190, 190, 185])
    face = entities.add_face([pt(-500, -500, 0), pt(9500, -500, 0), pt(9500, 9500, 0), pt(-500, 9500, 0)])
    face.material = floor if face
    components = request['components'].is_a?(Array) ? request['components'] : []
    components = [{'name' => '待确认构件', 'quantity' => 1, 'dimensions' => {'width' => 1000, 'length' => 1000, 'height' => 100}}] if components.empty?
    components.each_with_index { |component, index| add_component(entities, component, index) }
    model.active_view.camera = Sketchup::Camera.new(pt(7000, -7000, 5000), pt(3000, 3000, 800), Z_AXIS)
    model.commit_operation
    title = safe_name(request['title'], '材境改图结果模型')
    desktop = File.join(ENV['USERPROFILE'] || '.', 'Desktop')
    output_dir = request['outputDir'].to_s.empty? ? desktop : request['outputDir']
    Dir.mkdir(output_dir) unless Dir.exist?(output_dir)
    output = File.join(output_dir, title + '-' + Time.now.strftime('%Y%m%d-%H%M%S') + '.skp')
    model.save(output)
    output
  rescue => error
    model.abort_operation rescue nil
    raise error
  end

  def self.write_result(request_id, status, extra = {})
    write_json(File.join(DIR, 'result-' + request_id + '.json'), {'requestId' => request_id, 'status' => status, 'updatedAt' => Time.now.utc.iso8601}.merge(extra))
  end

  def self.poll
    ensure_dir
    heartbeat
    request_path = Dir[File.join(DIR, 'request-*.json')].sort.first
    return unless request_path
    request = JSON.parse(File.read(request_path, encoding: 'UTF-8'))
    request_id = request['requestId'].to_s
    File.delete(request_path) rescue nil
    write_result(request_id, 'building')
    begin
      output = build(request)
      write_result(request_id, 'complete', {'modelPath' => output, 'message' => 'SketchUp 模型已生成。'})
      UI.messagebox('材境 SketchUp 模型已生成：\n' + output)
    rescue => error
      write_result(request_id, 'error', {'message' => error.message.to_s[0, 240]})
      UI.messagebox('材境 SketchUp 模型生成失败：\n' + error.message.to_s[0, 240])
    end
  rescue => error
    log('poll error: ' + error.class.to_s + ': ' + error.message.to_s)
    heartbeat
  end

  unless defined?(@timer_started) && @timer_started
    @timer_started = true
    ensure_dir
    UI.start_timer(POLL_SECONDS, true) { poll }
    heartbeat
  end
end
