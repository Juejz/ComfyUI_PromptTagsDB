"""
Prompt Tags DB - Custom nodes for ComfyUI
"""

import os
import json
from aiohttp import web
from server import PromptServer

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
from . import database as db

# 强制重新加载模块，确保代码更新后立即生效
import importlib
importlib.reload(db)
from . import nodes
importlib.reload(nodes)

# 在 reload 之后再导入函数
from .nodes import load_tags_from_category

# 指定 web 目录，让 ComfyUI 加载前端 JS 文件
WEB_DIRECTORY = "./web"

# ==================== API 路由 ====================

# 加载标签
@PromptServer.instance.routes.post("/prompt_tags_db/load_tags")
async def load_tags_api(request):
    try:
        data = await request.json()
        category = data.get('category', 'default')
        db_name = data.get('database', None)  # 获取数据库名
        tags = load_tags_from_category(category, db_name)
        return web.json_response({"tags": tags})
    except Exception as e:
        print(f"[API V2] load_tags - 错误: {e}")
        import traceback
        traceback.print_exc()
        return web.json_response({"error": str(e)}, status=500)


# 获取所有分类
@PromptServer.instance.routes.get("/prompt_tags_db/categories")
async def get_categories_api(request):
    try:
        db_name = request.query.get('database', None)
        categories = db.get_all_categories(db_name)
        return web.json_response({"categories": categories})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 获取所有数据库
@PromptServer.instance.routes.get("/prompt_tags_db/databases")
async def get_databases_api(request):
    try:
        databases = db.get_available_databases()
        return web.json_response({"databases": databases})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 获取指定数据库的分类列表(用于切换数据库时更新category选项)
@PromptServer.instance.routes.get("/prompt_tags_db/categories_list")
async def get_categories_list_api(request):
    try:
        db_name = request.query.get('database', None)
        categories = db.get_all_categories(db_name)
        # 返回显示名称列表
        category_names = [cat['display_name'] for cat in categories]
        if not category_names:
            category_names = ["默认分类"]
        return web.json_response({"categories": category_names})
    except Exception as e:
        print(f"[API V2] categories_list - 错误: {e}")
        return web.json_response({"error": str(e)}, status=500)


# 创建分类
@PromptServer.instance.routes.post("/prompt_tags_db/categories")
async def create_category_api(request):
    try:
        data = await request.json()
        name = data.get('name')
        display_name = data.get('display_name')
        description = data.get('description', '')
        sort_order = data.get('sort_order', 0)
        
        if not name or not display_name:
            return web.json_response({"error": "name and display_name are required"}, status=400)
        
        category_id = db.create_category(name, display_name, description, sort_order)
        if category_id:
            return web.json_response({"success": True, "id": category_id})
        else:
            return web.json_response({"error": "Category already exists"}, status=400)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 更新分类
@PromptServer.instance.routes.put("/prompt_tags_db/categories/{id}")
async def update_category_api(request):
    try:
        category_id = int(request.match_info['id'])
        data = await request.json()
        
        success = db.update_category(category_id, **data)
        if success:
            return web.json_response({"success": True})
        else:
            return web.json_response({"error": "Category not found"}, status=404)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 删除分类
@PromptServer.instance.routes.delete("/prompt_tags_db/categories/{id}")
async def delete_category_api(request):
    try:
        category_id = int(request.match_info['id'])
        success = db.delete_category(category_id)
        if success:
            return web.json_response({"success": True})
        else:
            return web.json_response({"error": "Category not found"}, status=404)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 获取指定分类的标签
@PromptServer.instance.routes.get("/prompt_tags_db/tags/{category}")
async def get_tags_api(request):
    try:
        category = request.match_info['category']
        tags = db.get_tags_by_category(category)
        return web.json_response({"tags": tags})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 创建标签
@PromptServer.instance.routes.post("/prompt_tags_db/tags")
async def create_tag_api(request):
    try:
        data = await request.json()
        category_id = data.get('category_id')
        display_name = data.get('display_name')
        value = data.get('value')
        description = data.get('description', '')
        sort_order = data.get('sort_order', 0)
        
        if not category_id or not display_name or not value:
            return web.json_response({"error": "category_id, display_name and value are required"}, status=400)
        
        tag_id = db.create_tag(category_id, display_name, value, description, sort_order)
        return web.json_response({"success": True, "id": tag_id})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 更新标签
@PromptServer.instance.routes.put("/prompt_tags_db/tags/{id}")
async def update_tag_api(request):
    try:
        tag_id = int(request.match_info['id'])
        data = await request.json()
        
        success = db.update_tag(tag_id, **data)
        if success:
            return web.json_response({"success": True})
        else:
            return web.json_response({"error": "Tag not found"}, status=404)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 删除标签
@PromptServer.instance.routes.delete("/prompt_tags_db/tags/{id}")
async def delete_tag_api(request):
    try:
        tag_id = int(request.match_info['id'])
        success = db.delete_tag(tag_id)
        if success:
            return web.json_response({"success": True})
        else:
            return web.json_response({"error": "Tag not found"}, status=404)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# 搜索标签
@PromptServer.instance.routes.get("/prompt_tags_db/search")
async def search_tags_api(request):
    try:
        keyword = request.query.get('keyword', '')
        category = request.query.get('category', None)
        
        if not keyword:
            return web.json_response({"error": "keyword is required"}, status=400)
        
        tags = db.search_tags(keyword, category)
        return web.json_response({"tags": tags})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)

__all__ = ['NODE_CLASS_MAPPINGS', 'NODE_DISPLAY_NAME_MAPPINGS', 'WEB_DIRECTORY']
