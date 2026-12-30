import bpy, sys
from mathutils import Matrix
blend, out = sys.argv[sys.argv.index('--')+1:][:2]
bpy.ops.wm.open_mainfile(filepath=blend)
arm=bpy.data.objects['Armature']
for pb in arm.pose.bones: pb.matrix_basis=Matrix.Identity(4)
# 骨架以外的 modifier（例如頭盔的厚度）先套用，匯出時才不會消失
for o in bpy.data.objects:
    if o.type == 'MESH':
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            if m.type != 'ARMATURE':
                bpy.ops.object.modifier_apply(modifier=m.name)
# 底模帶來的頂點色全是白色，網頁用不到，拿掉省檔案大小
for o in bpy.data.objects:
    if o.type == 'MESH':
        while o.data.color_attributes:
            o.data.color_attributes.remove(o.data.color_attributes[0])
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o is arm or (o.type=='MESH' and o.parent is arm) or (o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)):
        o.select_set(True); print('EXPORT',o.name)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_skins=True, export_yup=True, export_apply=False, export_image_format='JPEG', export_tangents=True)
