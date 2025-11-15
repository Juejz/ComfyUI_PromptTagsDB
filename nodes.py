"""  
Prompt Tags DB Nodes
自定义工具节点集合
"""

import os
from . import database as db

# 节点分类 - 带图标便于识别

CATEGORY_PREFIX = "🏷️ Prompt Tags DB"

# 获取当前文件所在目录
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
TAGS_DIR = os.path.join(CURRENT_DIR, "tags")


def get_tag_categories(db_name=None):
    """获取所有标签分类（返回中文显示名）"""
    categories = db.get_all_categories(db_name)
    # 返回中文显示名称列表
    category_names = [cat['display_name'] for cat in categories]
    
    # 如果没有分类，返回默认
    if not category_names:
        category_names = ["默认分类"]
    
    return category_names


def load_tags_from_category(category, db_name=None):
    """从指定分类加载标签（按二级分类分组）
    
    Args:
        category: 分类的中文显示名称
        db_name: 数据库文件名
    """
    # 通过中文显示名称查找分类
    categories = db.get_all_categories(db_name)
    category_data = None
    for cat in categories:
        if cat['display_name'] == category:
            category_data = cat
            break
    
    if not category_data:
        return "标签1:tag1,标签2:tag2,标签3:tag3"
    
    # 使用分类的 name 字段查询标签
    tags = db.get_tags_by_category(category_data['name'], db_name)
    
    if not tags:
        return "标签1:tag1,标签2:tag2,标签3:tag3"
    
    # 按二级分类分组，格式："[二级分类名],显示名称:值,显示名称:值,..."
    result = []
    current_subcat = None
    
    for tag in tags:
        subcat_name = tag['subcategory_name']
        
        # 如果是新的二级分类，添加分类标记
        if subcat_name != current_subcat:
            if current_subcat is not None:
                # 不是第一个分组，添加分隔符
                pass
            result.append(f"[{subcat_name}]")
            current_subcat = subcat_name
        
        # 添加标签
        result.append(f"{tag['display_name']}:{tag['value']}")
    
    return ','.join(result)


def get_tags_with_ids(category):
    """获取标签及其ID（用于统计使用次数）
    
    Args:
        category: 分类的中文显示名称
    """
    # 通过中文显示名称查找分类
    categories = db.get_all_categories()
    category_data = None
    for cat in categories:
        if cat['display_name'] == category:
            category_data = cat
            break
    
    if not category_data:
        return {}
    
    # 使用分类的 name 字段查询标签
    tags = db.get_tags_by_category(category_data['name'])
    return {tag['value']: tag['id'] for tag in tags}


class PromptTextNode:
    """示例文本节点"""
    
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"default": "Hello Sirius", "multiline": True}),
            }
        }
    
    RETURN_TYPES = ("STRING",)
    FUNCTION = "process_text"
    CATEGORY = CATEGORY_PREFIX
    
    def process_text(self, text):
        return (text,)


class PromptTagSelectorNode:
    """标签选择器节点 - 通过点击标签按钮组合字符串"""
    
    @classmethod
    def INPUT_TYPES(cls):
        # 获取所有可用的数据库
        databases = db.get_available_databases()
        default_db = databases[0] if databases else "sirius_tags.db"
        
        # 获取所有标签分类（使用默认数据库）
        categories = get_tag_categories(default_db)
        default_category = categories[0] if categories else "default"
        
        return {
            "required": {
                "database": (databases, {"default": default_db}),
                "category": (categories, {"default": default_category}),
                "tags": ("STRING", {
                    "default": "",  # 留空，由前端动态加载
                    "multiline": False,
                }),
                "separator": ("STRING", {"default": ", "}),
                "selected": ("STRING", {"default": ""}),
            }
        }
    
    RETURN_TYPES = ("STRING", "STRING",)
    RETURN_NAMES = ("values_text", "labels_text",)
    FUNCTION = "process_tags"
    CATEGORY = CATEGORY_PREFIX
    
    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # 让节点总是重新执行，以便动态加载标签
        return float("nan")
    
    @classmethod
    def VALIDATE_INPUTS(cls, database, category, **kwargs):
        """验证输入参数 - 允许跨数据库的 category"""
        # 获取指定数据库的分类列表
        categories = get_tag_categories(database)
        
        # 检查 category 是否在该数据库的分类列表中
        if category not in categories:
            # 如果不在，返回 True（允许通过）而不是报错
            # 这样可以避免切换数据库时验证失败
            return True
        
        return True
    
    def process_tags(self, database, category, tags, separator, selected=""):
        # 如果 tags 为空，从数据库加载当前分类的标签
        if not tags:
            tags = load_tags_from_category(category, database)
        
        # selected 从前端传过来，支持两种格式：
        # 1. 新格式: "label1::value1,label2::value2" (包含中文名)
        # 2. 旧格式: "value1,value2" (只有英文名)
        if selected:
            # 分割标签
            tag_items = [item.strip() for item in selected.split(",") if item.strip()]
            
            # 解析每个标签，提取 value 和 label 部分
            values = []
            labels = []
            for item in tag_items:
                if "::" in item:
                    # 新格式，提取 label 和 value 部分 (label::value)
                    parts = item.split("::", 1)
                    if len(parts) == 2:
                        labels.append(parts[0])  # 取 label (中文名)
                        values.append(parts[1])  # 取 value (英文名)
                else:
                    # 旧格式，只有 value
                    values.append(item)
                    labels.append(item)  # 旧格式没有 label，使用 value
            
            result = separator.join(values)
            labels_result = separator.join(labels)
        else:
            result = ""
            labels_result = ""
        
        return (result, labels_result)


class PromptTextPreviewNode:
    """文本预览节点 - 显示输入的文本内容"""
    
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"forceInput": True}),
            }
        }
    
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    FUNCTION = "preview_text"
    OUTPUT_NODE = True
    CATEGORY = CATEGORY_PREFIX
    
    def preview_text(self, text=""):
        # 返回文本，同时在前端显示
        return (text,)


# 节点类映射字典
NODE_CLASS_MAPPINGS = {
    "PromptTextNode": PromptTextNode,
    "PromptTagSelectorNode": PromptTagSelectorNode,
    "PromptTextPreviewNode": PromptTextPreviewNode,
}

# 节点显示名称映射字典
NODE_DISPLAY_NAME_MAPPINGS = {
    "PromptTextNode": "📝 Prompt 文本节点",
    "PromptTagSelectorNode": "🎯 Prompt 标签选择器",
    "PromptTextPreviewNode": "👁️ Prompt 文本预览",
}
