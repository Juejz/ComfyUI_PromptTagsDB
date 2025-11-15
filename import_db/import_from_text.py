#!/usr/bin/env python3
"""
从文本文件导入标签数据到 Sirius Tools V2
支持多种文本格式
"""

import os
import sys
import re

# 添加父目录到 Python 路径，以便导入 database 模块
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(CURRENT_DIR)
if PARENT_DIR not in sys.path:
    sys.path.insert(0, PARENT_DIR)

# 从父目录导入 sirius_tools_v2 的 database 模块
from database import (
    get_category_by_name,
    create_category,
    create_subcategory,
    create_tag,
    get_subcategories_by_category,
    get_tags_by_subcategory_id
)


def parse_format1(content):
    """
    解析格式1：简单格式
    
    格式示例：
    # 一级分类: lighting (光照)
    ## 二级分类: natural (自然光)
    自然光: natural_light
    柔和光: soft_light
    ## 二级分类: artificial (人工光)
    戏剧性光: dramatic_light
    霓虹灯: neon_light
    
    # 一级分类: quality (质量)
    ## 二级分类: resolution (分辨率)
    高质量: high_quality
    超高清: ultra_hd
    """
    data = {}
    current_category = None
    current_subcategory = None
    
    for line in content.split('\n'):
        line = line.strip()
        if not line or line.startswith('//'):
            continue
        
        # 一级分类: # 一级分类: name (display_name) 或 name（display_name）
        if line.startswith('# 一级分类:') or line.startswith('#一级分类:'):
            # 支持中文括号和英文括号
            match = re.match(r'#\s*一级分类:\s*([a-zA-Z_]+)\s*[\(（]([^\)）]+)[\)）]', line)
            if match:
                cat_name = match.group(1).strip()
                cat_display = match.group(2).strip()
                current_category = cat_name
                if current_category not in data:
                    data[current_category] = {
                        'display_name': cat_display,
                        'subcategories': {}
                    }
        
        # 二级分类: ## 二级分类: name (display_name) 或 name（display_name）
        elif line.startswith('## 二级分类:') or line.startswith('##二级分类:'):
            # 支持中文括号和英文括号
            match = re.match(r'##\s*二级分类:\s*([a-zA-Z_]+)\s*[\(（]([^\)）]+)[\)）]', line)
            if match and current_category:
                subcat_name = match.group(1).strip()
                subcat_display = match.group(2).strip()
                current_subcategory = subcat_name
                if current_subcategory not in data[current_category]['subcategories']:
                    data[current_category]['subcategories'][current_subcategory] = {
                        'display_name': subcat_display,
                        'tags': []
                    }
        
        # 标签: 显示名: 值
        elif ':' in line and current_category and current_subcategory:
            parts = line.split(':', 1)
            if len(parts) == 2:
                display_name = parts[0].strip()
                value = parts[1].strip()
                data[current_category]['subcategories'][current_subcategory]['tags'].append({
                    'display_name': display_name,
                    'value': value
                })
    
    return data


def parse_format2(content):
    """
    解析格式2：JSON风格
    
    格式示例：
    [lighting] 光照
      [natural] 自然光
        自然光 = natural_light
        柔和光 = soft_light
      [artificial] 人工光
        戏剧性光 = dramatic_light
        霓虹灯 = neon_light
    
    [quality] 质量
      [resolution] 分辨率
        高质量 = high_quality
        超高清 = ultra_hd
    """
    data = {}
    current_category = None
    current_subcategory = None
    
    for line in content.split('\n'):
        line = line.strip()
        if not line or line.startswith('//'):
            continue
        
        # 一级分类: [name] display_name
        if line.startswith('[') and not line.startswith('  '):
            match = re.match(r'\[(\w+)\]\s+(.+)', line)
            if match:
                cat_name = match.group(1).strip()
                cat_display = match.group(2).strip()
                current_category = cat_name
                if current_category not in data:
                    data[current_category] = {
                        'display_name': cat_display,
                        'subcategories': {}
                    }
        
        # 二级分类: 前面有2个空格的 [name] display_name
        elif line.startswith('[') and current_category:
            original_line = content.split('\n')[content.split('\n').index('  ' + line)]
            if original_line.startswith('  '):
                match = re.match(r'\[(\w+)\]\s+(.+)', line)
                if match:
                    subcat_name = match.group(1).strip()
                    subcat_display = match.group(2).strip()
                    current_subcategory = subcat_name
                    if current_subcategory not in data[current_category]['subcategories']:
                        data[current_category]['subcategories'][current_subcategory] = {
                            'display_name': subcat_display,
                            'tags': []
                        }
        
        # 标签: 显示名 = 值
        elif '=' in line and current_category and current_subcategory:
            parts = line.split('=', 1)
            if len(parts) == 2:
                display_name = parts[0].strip()
                value = parts[1].strip()
                data[current_category]['subcategories'][current_subcategory]['tags'].append({
                    'display_name': display_name,
                    'value': value
                })
    
    return data


def parse_format3(content):
    """
    解析格式3：CSV风格
    
    格式示例：
    一级分类,二级分类,显示名,值
    lighting,光照,natural,自然光,自然光,natural_light
    lighting,光照,natural,自然光,柔和光,soft_light
    lighting,光照,artificial,人工光,戏剧性光,dramatic_light
    quality,质量,resolution,分辨率,高质量,high_quality
    """
    data = {}
    
    for line in content.split('\n'):
        line = line.strip()
        if not line or line.startswith('#') or line.startswith('//'):
            continue
        
        # 跳过表头
        if '一级分类' in line and '二级分类' in line:
            continue
        
        parts = [p.strip() for p in line.split(',')]
        if len(parts) >= 6:
            cat_name = parts[0]
            cat_display = parts[1]
            subcat_name = parts[2]
            subcat_display = parts[3]
            tag_display = parts[4]
            tag_value = parts[5]
            
            if cat_name not in data:
                data[cat_name] = {
                    'display_name': cat_display,
                    'subcategories': {}
                }
            
            if subcat_name not in data[cat_name]['subcategories']:
                data[cat_name]['subcategories'][subcat_name] = {
                    'display_name': subcat_display,
                    'tags': []
                }
            
            data[cat_name]['subcategories'][subcat_name]['tags'].append({
                'display_name': tag_display,
                'value': tag_value
            })
    
    return data


def detect_format(content):
    """自动检测文件格式"""
    # 检测格式1
    if re.search(r'#\s*一级分类:', content) or re.search(r'##\s*二级分类:', content):
        return 'format1'
    
    # 检测格式2
    if re.search(r'\[\w+\]\s+\S+', content) and '=' in content:
        return 'format2'
    
    # 检测格式3
    if '一级分类' in content and '二级分类' in content and content.count(',') > 10:
        return 'format3'
    
    # 默认使用格式1
    return 'format1'


def import_data(data, overwrite=False):
    """
    导入数据到数据库
    
    Args:
        data: 解析后的数据字典
        overwrite: 是否覆盖已存在的数据
    """
    stats = {
        'categories': 0,
        'subcategories': 0,
        'tags': 0,
        'skipped': 0
    }
    
    for cat_name, cat_data in data.items():
        print(f"\n处理一级分类: {cat_name} ({cat_data['display_name']})")
        
        # 检查分类是否已存在
        existing_cat = get_category_by_name(cat_name)
        if existing_cat:
            print(f"  ⚠ 分类 '{cat_name}' 已存在")
            if not overwrite:
                print(f"  跳过分类 '{cat_name}'（使用 --overwrite 参数覆盖）")
                stats['skipped'] += 1
                continue
            cat_id = existing_cat['id']
        else:
            # 创建一级分类
            cat_id = create_category(
                name=cat_name,
                display_name=cat_data['display_name'],
                description=f"从文本文件导入的 {cat_data['display_name']} 分类"
            )
            print(f"  ✓ 创建分类 ID: {cat_id}")
            stats['categories'] += 1
        
        # 处理二级分类
        sort_order = 0
        for subcat_name, subcat_data in cat_data['subcategories'].items():
            print(f"    处理二级分类: {subcat_name} ({subcat_data['display_name']})")
            
            # 检查二级分类是否已存在
            existing_subcats = get_subcategories_by_category(cat_name)
            existing_subcat = next((s for s in existing_subcats if s['name'] == subcat_name), None)
            
            if existing_subcat:
                print(f"      ⚠ 二级分类 '{subcat_name}' 已存在")
                if not overwrite:
                    print(f"      跳过二级分类 '{subcat_name}'")
                    stats['skipped'] += 1
                    continue
                subcat_id = existing_subcat['id']
            else:
                # 创建二级分类
                subcat_id = create_subcategory(
                    category_id=cat_id,
                    name=subcat_name,
                    display_name=subcat_data['display_name'],
                    sort_order=sort_order
                )
                print(f"      ✓ 创建二级分类 ID: {subcat_id}")
                stats['subcategories'] += 1
            
            # 处理标签
            tag_sort_order = 0
            for tag in subcat_data['tags']:
                # 检查标签是否已存在
                existing_tags = get_tags_by_subcategory_id(subcat_id)
                existing_tag = next((t for t in existing_tags if t['value'] == tag['value']), None)
                
                if existing_tag and not overwrite:
                    print(f"        ⊙ 标签 '{tag['display_name']}' 已存在，跳过")
                    stats['skipped'] += 1
                    continue
                
                # 创建标签
                tag_id = create_tag(
                    subcategory_id=subcat_id,
                    display_name=tag['display_name'],
                    value=tag['value'],
                    sort_order=tag_sort_order
                )
                print(f"        ✓ 创建标签: {tag['display_name']} = {tag['value']}")
                stats['tags'] += 1
                tag_sort_order += 1
            
            sort_order += 1
    
    return stats


def main():
    """主函数"""
    import argparse
    
    parser = argparse.ArgumentParser(
        description='从文本文件导入标签数据到 Sirius Tools V2',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
支持的文本格式：

格式1 - Markdown风格（推荐）:
  # 一级分类: lighting (光照)
  ## 二级分类: natural (自然光)
  自然光: natural_light
  柔和光: soft_light

格式2 - 缩进风格:
  [lighting] 光照
    [natural] 自然光
      自然光 = natural_light
      柔和光 = soft_light

格式3 - CSV风格:
  一级分类,二级分类,显示名,值
  lighting,光照,natural,自然光,自然光,natural_light

示例:
  python import_from_text.py data.txt
  python import_from_text.py data.txt --format format1
  python import_from_text.py data.txt --overwrite
        """
    )
    
    parser.add_argument('file', help='要导入的文本文件路径')
    parser.add_argument('--format', choices=['format1', 'format2', 'format3', 'auto'],
                        default='auto', help='指定文件格式（默认自动检测）')
    parser.add_argument('--overwrite', action='store_true',
                        help='覆盖已存在的数据')
    parser.add_argument('--encoding', default='utf-8',
                        help='文件编码（默认：utf-8）')
    
    args = parser.parse_args()
    
    # 检查文件是否存在
    if not os.path.exists(args.file):
        print(f"❌ 错误: 文件 '{args.file}' 不存在")
        sys.exit(1)
    
    # 读取文件
    try:
        with open(args.file, 'r', encoding=args.encoding) as f:
            content = f.read()
    except Exception as e:
        print(f"❌ 读取文件失败: {e}")
        sys.exit(1)
    
    # 检测或使用指定格式
    if args.format == 'auto':
        detected_format = detect_format(content)
        print(f"🔍 自动检测到格式: {detected_format}")
    else:
        detected_format = args.format
        print(f"📝 使用指定格式: {detected_format}")
    
    # 解析数据
    try:
        if detected_format == 'format1':
            data = parse_format1(content)
        elif detected_format == 'format2':
            data = parse_format2(content)
        elif detected_format == 'format3':
            data = parse_format3(content)
        else:
            print(f"❌ 不支持的格式: {detected_format}")
            sys.exit(1)
    except Exception as e:
        print(f"❌ 解析文件失败: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
    
    if not data:
        print("❌ 未能从文件中解析到任何数据")
        sys.exit(1)
    
    print(f"\n📊 解析结果:")
    print(f"  一级分类数量: {len(data)}")
    total_subcats = sum(len(cat['subcategories']) for cat in data.values())
    print(f"  二级分类数量: {total_subcats}")
    total_tags = sum(
        len(subcat['tags'])
        for cat in data.values()
        for subcat in cat['subcategories'].values()
    )
    print(f"  标签总数: {total_tags}")
    
    # 导入数据
    print("\n🚀 开始导入数据...")
    stats = import_data(data, overwrite=args.overwrite)
    
    # 显示统计
    print("\n" + "="*60)
    print("✅ 导入完成!")
    print(f"  新增一级分类: {stats['categories']}")
    print(f"  新增二级分类: {stats['subcategories']}")
    print(f"  新增标签: {stats['tags']}")
    if stats['skipped'] > 0:
        print(f"  跳过项目: {stats['skipped']}")
    print("="*60)


if __name__ == '__main__':
    main()
