const escRuby = value => String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
const n = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const colorFor = c => {
  const s = String(c.materialId || c.name || '').toLowerCase();
  if (/red|红|橙/.test(s)) return [208, 58, 74];
  if (/wood|木/.test(s)) return [168, 112, 62];
  if (/metal|金属|黑/.test(s)) return [45, 45, 48];
  if (/glass|玻璃/.test(s)) return [120, 170, 190];
  if (/tile|砖|石|stone/.test(s)) return [190, 185, 175];
  return [180, 180, 175];
};

export function sketchupScript(project) {
  const components = (project.components || []).filter(c => c.confirmed || c.dimensions?.width || c.dimensions?.length || c.dimensions?.height);
  const rows = components.map((c, i) => {
    const d = c.dimensions || {};
    const color = colorFor(c);
    return `  add_box(ents, '${escRuby(c.name || '构件 ' + (i + 1))}', ${n(d.width)}, ${n(d.length)}, ${n(d.height)}, ${Math.max(1, Math.round(n(c.quantity, 1)))}, ${color.join(', ')})`;
  }).join('\n');

  return `# 材境：由以图改图结果生成的 SketchUp 模型脚本
# 运行方式：在 SketchUp Ruby Console 中执行 load '本文件完整路径'
require 'sketchup.rb'

module MaterialAtlasGeneratedModel
  INCH_PER_MM = 0.03937007874015748
  def self.pt(x, y, z)
    Geom::Point3d.new(x * INCH_PER_MM, y * INCH_PER_MM, z * INCH_PER_MM)
  end
  def self.material(name, r, g, b)
    m = $model.materials[name] || $model.materials.add(name)
    m.color = Sketchup::Color.new(r, g, b)
    m
  end
  def self.add_box(ents, name, width_mm, length_mm, height_mm, quantity, r, g, b)
    width = [width_mm.to_f, 100.0].max
    length = [length_mm.to_f, 100.0].max
    height = [height_mm.to_f, 20.0].max
    mat = material('材境_' + name, r, g, b)
    quantity.times do |i|
      x = (i % 5) * (width + 150.0)
      y = (i / 5) * (length + 150.0)
      group = ents.add_group
      group.name = name + '_' + (i + 1).to_s
      face = group.entities.add_face([pt(x, y, 0), pt(x + width, y, 0), pt(x + width, y + length, 0), pt(x, y + length, 0)])
      face.pushpull(height * INCH_PER_MM) if face
      group.material = mat
    end
  end
  def self.build
    # Build in a new document so the currently open SketchUp project is preserved.
    Sketchup.file_new
    $model = Sketchup.active_model
    $model.start_operation('材境：改图结果生成 SketchUp 模型', true)
    ents = $model.active_entities
    floor = material('材境_基准地面', 190, 190, 185)
    face = ents.add_face([pt(-500, -500, 0), pt(9500, -500, 0), pt(9500, 9500, 0), pt(-500, 9500, 0)])
    face.material = floor if face
${rows || "  add_box(ents, '待确认构件', 1000, 1000, 100, 1, 180, 180, 175)"}
    view = $model.active_view
    view.camera = Sketchup::Camera.new(pt(7000, -7000, 5000), pt(3000, 3000, 800), Z_AXIS)
    $model.commit_operation
    output = File.join(File.dirname(__FILE__), '材境-改图结果模型.skp')
    $model.save(output)
    UI.messagebox('材境 SketchUp 模型已生成：\\n' + output)
  rescue => e
    $model.abort_operation rescue nil
    UI.messagebox('材境模型生成失败：\\n' + e.message)
  end
end
MaterialAtlasGeneratedModel.build
`;
}
