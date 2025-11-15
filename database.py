"""
Prompt Tags DB - 数据库管理模块
使用 SQLite 管理标签数据
"""

import sqlite3
import os
import threading
import glob

# 获取当前文件所在目录
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
# 数据库目录
DBS_DIR = os.path.join(CURRENT_DIR, "dbs")
# 默认数据库路径
DEFAULT_DB_NAME = "sirius_tags.db"
DB_PATH = os.path.join(DBS_DIR, DEFAULT_DB_NAME)

# 确保 dbs 目录存在
if not os.path.exists(DBS_DIR):
    os.makedirs(DBS_DIR)

# 线程安全的数据库连接池（支持多数据库）
_local = threading.local()


def get_db_path(db_name=None):
    """获取数据库文件路径
    
    Args:
        db_name: 数据库文件名（不含路径），如 "my_tags.db"。为 None 时使用默认数据库
    
    Returns:
        完整的数据库文件路径
    """
    if db_name is None:
        db_name = DEFAULT_DB_NAME
    return os.path.join(DBS_DIR, db_name)


def get_available_databases():
    """获取所有可用的数据库文件列表
    
    Returns:
        数据库文件名列表（不含路径，只有文件名）
    """
    db_files = glob.glob(os.path.join(DBS_DIR, "*.db"))
    db_names = [os.path.basename(f) for f in db_files]
    
    # 如果没有数据库文件，确保至少有默认数据库
    if not db_names:
        # 创建默认数据库
        init_database(DEFAULT_DB_NAME)
        db_names = [DEFAULT_DB_NAME]
    
    return sorted(db_names)


def get_db_connection(db_name=None):
    """获取线程安全的数据库连接
    
    Args:
        db_name: 数据库文件名，为 None 时使用默认数据库
    """
    if db_name is None:
        db_name = DEFAULT_DB_NAME
    
    # 使用数据库名作为连接池的键
    if not hasattr(_local, 'connections'):
        _local.connections = {}
    
    if db_name not in _local.connections:
        db_path = get_db_path(db_name)
        _local.connections[db_name] = sqlite3.connect(db_path, check_same_thread=False)
        _local.connections[db_name].row_factory = sqlite3.Row
    
    return _local.connections[db_name]


def init_database(db_name=None):
    """初始化数据库表结构
    
    Args:
        db_name: 数据库文件名，为 None 时使用默认数据库
    """
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    
    # 创建一级分类表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            description TEXT,
            sort_order INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 创建二级分类表（子分类）
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS subcategories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            display_name TEXT NOT NULL,
            description TEXT,
            sort_order INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE,
            UNIQUE(category_id, name)
        )
    ''')
    
    # 创建标签表（关联到二级分类）
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subcategory_id INTEGER NOT NULL,
            display_name TEXT NOT NULL,
            value TEXT NOT NULL,
            description TEXT,
            sort_order INTEGER DEFAULT 0,
            use_count INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (subcategory_id) REFERENCES subcategories(id) ON DELETE CASCADE
        )
    ''')
    
    # 创建索引
    cursor.execute('CREATE INDEX IF NOT EXISTS idx_tags_subcategory ON tags(subcategory_id)')
    cursor.execute('CREATE INDEX IF NOT EXISTS idx_subcategories_category ON subcategories(category_id)')
    cursor.execute('CREATE INDEX IF NOT EXISTS idx_categories_name ON categories(name)')
    
    conn.commit()
    
    # 如果是首次初始化，导入默认数据
    cursor.execute('SELECT COUNT(*) FROM categories')
    if cursor.fetchone()[0] == 0:
        _import_default_data(conn)


def _import_default_data(conn):
    """导入默认数据"""
    # 创建示例数据
    _create_example_data(conn)
    conn.commit()


def _create_example_data(conn):
    """创建示例数据"""
    cursor = conn.cursor()
    
    # 创建一级分类: lighting
    cursor.execute('''
        INSERT INTO categories (name, display_name, description, sort_order)
        VALUES (?, ?, ?, ?)
    ''', ("lighting", "光照", "光照相关标签", 0))
    lighting_cat_id = cursor.lastrowid
    
    # 创建二级分类
    cursor.execute('''
        INSERT INTO subcategories (category_id, name, display_name, sort_order)
        VALUES (?, ?, ?, ?)
    ''', (lighting_cat_id, "natural", "自然光", 0))
    natural_subcat_id = cursor.lastrowid
    
    cursor.execute('''
        INSERT INTO subcategories (category_id, name, display_name, sort_order)
        VALUES (?, ?, ?, ?)
    ''', (lighting_cat_id, "artificial", "人工光", 1))
    artificial_subcat_id = cursor.lastrowid
    
    # 创建标签
    tags_data = [
        (natural_subcat_id, "自然光", "natural_light", 0),
        (natural_subcat_id, "柔和光", "soft_light", 1),
        (artificial_subcat_id, "戏剧性光", "dramatic_light", 0),
        (artificial_subcat_id, "霓虹灯", "neon_light", 1),
    ]
    
    for subcat_id, display_name, value, sort_order in tags_data:
        cursor.execute('''
            INSERT INTO tags (subcategory_id, display_name, value, sort_order)
            VALUES (?, ?, ?, ?)
        ''', (subcat_id, display_name, value, sort_order))
    
    # 创建一级分类: quality
    cursor.execute('''
        INSERT INTO categories (name, display_name, description, sort_order)
        VALUES (?, ?, ?, ?)
    ''', ("quality", "质量", "质量相关标签", 1))
    quality_cat_id = cursor.lastrowid
    
    # 创建二级分类
    cursor.execute('''
        INSERT INTO subcategories (category_id, name, display_name, sort_order)
        VALUES (?, ?, ?, ?)
    ''', (quality_cat_id, "resolution", "分辨率", 0))
    resolution_subcat_id = cursor.lastrowid
    
    # 创建标签
    quality_tags = [
        (resolution_subcat_id, "高质量", "high_quality", 0),
        (resolution_subcat_id, "超高清", "ultra_hd", 1),
        (resolution_subcat_id, "4K分辨率", "4k_resolution", 2),
        (resolution_subcat_id, "8K分辨率", "8k_resolution", 3),
    ]
    
    for subcat_id, display_name, value, sort_order in quality_tags:
        cursor.execute('''
            INSERT INTO tags (subcategory_id, display_name, value, sort_order)
            VALUES (?, ?, ?, ?)
        ''', (subcat_id, display_name, value, sort_order))


# ==================== 分类管理 ====================

def get_all_categories(db_name=None):
    """获取所有分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM categories ORDER BY sort_order, name')
    return [dict(row) for row in cursor.fetchall()]


def get_category_by_name(name, db_name=None):
    """根据名称获取分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM categories WHERE name = ?', (name,))
    row = cursor.fetchone()
    return dict(row) if row else None


def create_category(name, display_name, description=None, sort_order=0, db_name=None):
    """创建新分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    try:
        cursor.execute('''
            INSERT INTO categories (name, display_name, description, sort_order)
            VALUES (?, ?, ?, ?)
        ''', (name, display_name, description, sort_order))
        conn.commit()
        return cursor.lastrowid
    except sqlite3.IntegrityError:
        return None  # 分类名已存在


def update_category(category_id, db_name=None, **kwargs):
    """更新分类信息"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    
    allowed_fields = ['name', 'display_name', 'description', 'sort_order']
    updates = []
    values = []
    
    for field in allowed_fields:
        if field in kwargs:
            updates.append(f'{field} = ?')
            values.append(kwargs[field])
    
    if not updates:
        return False
    
    values.append(category_id)
    sql = f'UPDATE categories SET {", ".join(updates)} WHERE id = ?'
    
    cursor.execute(sql, values)
    conn.commit()
    return cursor.rowcount > 0


def delete_category(category_id, db_name=None):
    """删除分类（级联删除关联的标签）"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('DELETE FROM categories WHERE id = ?', (category_id,))
    conn.commit()
    return cursor.rowcount > 0


# ==================== 二级分类（子分类）管理 ====================

def get_subcategories_by_category(category_name, db_name=None):
    """获取指定一级分类下的所有二级分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('''
        SELECT s.* FROM subcategories s
        JOIN categories c ON s.category_id = c.id
        WHERE c.name = ?
        ORDER BY s.sort_order, s.display_name
    ''', (category_name,))
    return [dict(row) for row in cursor.fetchall()]


def get_subcategory_by_id(subcategory_id, db_name=None):
    """根据ID获取二级分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM subcategories WHERE id = ?', (subcategory_id,))
    row = cursor.fetchone()
    return dict(row) if row else None


def create_subcategory(category_id, name, display_name, description=None, sort_order=0, db_name=None):
    """创建新的二级分类"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    try:
        cursor.execute('''
            INSERT INTO subcategories (category_id, name, display_name, description, sort_order)
            VALUES (?, ?, ?, ?, ?)
        ''', (category_id, name, display_name, description, sort_order))
        conn.commit()
        return cursor.lastrowid
    except sqlite3.IntegrityError:
        return None


# ==================== 标签管理 ====================

def get_tags_by_category(category_name, db_name=None):
    """获取指定分类的所有标签(按二级分类分组)"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('''
        SELECT t.*, s.display_name as subcategory_name, s.sort_order as subcategory_sort
        FROM tags t
        JOIN subcategories s ON t.subcategory_id = s.id
        JOIN categories c ON s.category_id = c.id
        WHERE c.name = ?
        ORDER BY s.sort_order, s.display_name, t.sort_order, t.display_name
    ''', (category_name,))
    return [dict(row) for row in cursor.fetchall()]


def get_tags_by_subcategory_id(subcategory_id, db_name=None):
    """根据二级分类ID获取标签"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('''
        SELECT * FROM tags
        WHERE subcategory_id = ?
        ORDER BY sort_order, display_name
    ''', (subcategory_id,))
    return [dict(row) for row in cursor.fetchall()]


def create_tag(subcategory_id, display_name, value, description=None, sort_order=0, db_name=None):
    """创建新标签"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO tags (subcategory_id, display_name, value, description, sort_order)
        VALUES (?, ?, ?, ?, ?)
    ''', (subcategory_id, display_name, value, description, sort_order))
    conn.commit()
    return cursor.lastrowid


def update_tag(tag_id, db_name=None, **kwargs):
    """更新标签信息"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    
    allowed_fields = ['display_name', 'value', 'description', 'sort_order', 'use_count']
    updates = []
    values = []
    
    for field in allowed_fields:
        if field in kwargs:
            updates.append(f'{field} = ?')
            values.append(kwargs[field])
    
    if not updates:
        return False
    
    values.append(tag_id)
    sql = f'UPDATE tags SET {", ".join(updates)} WHERE id = ?'
    
    cursor.execute(sql, values)
    conn.commit()
    return cursor.rowcount > 0


def delete_tag(tag_id, db_name=None):
    """删除标签"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('DELETE FROM tags WHERE id = ?', (tag_id,))
    conn.commit()
    return cursor.rowcount > 0


def increment_tag_use_count(tag_id, db_name=None):
    """增加标签使用次数"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    cursor.execute('UPDATE tags SET use_count = use_count + 1 WHERE id = ?', (tag_id,))
    conn.commit()


def search_tags(keyword, category_name=None, db_name=None):
    """搜索标签"""
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    
    if category_name:
        cursor.execute('''
            SELECT t.*, s.display_name as subcategory_name FROM tags t
            JOIN subcategories s ON t.subcategory_id = s.id
            JOIN categories c ON s.category_id = c.id
            WHERE c.name = ? AND (t.display_name LIKE ? OR t.value LIKE ? OR t.description LIKE ?)
            ORDER BY t.use_count DESC, t.sort_order
        ''', (category_name, f'%{keyword}%', f'%{keyword}%', f'%{keyword}%'))
    else:
        cursor.execute('''
            SELECT t.*, s.display_name as subcategory_name FROM tags t
            JOIN subcategories s ON t.subcategory_id = s.id
            WHERE t.display_name LIKE ? OR t.value LIKE ? OR t.description LIKE ?
            ORDER BY t.use_count DESC, t.sort_order
        ''', (f'%{keyword}%', f'%{keyword}%', f'%{keyword}%'))
    
    return [dict(row) for row in cursor.fetchall()]


# 初始化数据库
init_database()
