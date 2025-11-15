"""
MySQL 提示词数据导入到 SQLite 数据库
从 tags.sql 文件导入数据到 sirius_tags.db
"""

import re
import sqlite3
import os

# 当前目录
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
SQL_FILE = os.path.join(CURRENT_DIR, "tags.sql")
DB_PATH = os.path.join(CURRENT_DIR, "../sirius_tags.db")


def parse_insert_values(insert_sql):
    """解析 MySQL INSERT 语句中的值"""
    # 匹配 INSERT INTO 语句中的 VALUES 部分
    pattern = r"VALUES\s*(.+?)(?:;|$)"
    match = re.search(pattern, insert_sql, re.DOTALL | re.IGNORECASE)
    
    if not match:
        return []
    
    values_str = match.group(1)
    
    # 解析括号中的值
    rows = []
    current_row = []
    in_quotes = False
    quote_char = None
    current_value = ""
    paren_depth = 0
    
    i = 0
    while i < len(values_str):
        char = values_str[i]
        
        # 处理引号
        if char in ("'", '"') and (i == 0 or values_str[i-1] != '\\'):
            if not in_quotes:
                in_quotes = True
                quote_char = char
            elif char == quote_char:
                in_quotes = False
                quote_char = None
        
        # 处理括号
        if not in_quotes:
            if char == '(':
                paren_depth += 1
                if paren_depth == 1:
                    i += 1
                    continue
            elif char == ')':
                paren_depth -= 1
                if paren_depth == 0:
                    if current_value:
                        current_row.append(parse_value(current_value.strip()))
                    if current_row:
                        rows.append(current_row)
                    current_row = []
                    current_value = ""
                    i += 1
                    continue
            elif char == ',' and paren_depth == 1:
                current_row.append(parse_value(current_value.strip()))
                current_value = ""
                i += 1
                continue
        
        if paren_depth > 0:
            current_value += char
        
        i += 1
    
    return rows


def parse_value(value):
    """解析单个值"""
    value = value.strip()
    
    # NULL 值
    if value.upper() == 'NULL':
        return None
    
    # 字符串值
    if value.startswith("'") and value.endswith("'"):
        # 去掉引号并处理转义
        return value[1:-1].replace("\\'", "'").replace("\\\\", "\\")
    
    # 数字值
    try:
        if '.' in value:
            return float(value)
        return int(value)
    except ValueError:
        return value


def import_data():
    """导入数据"""
    print("开始导入数据...")
    
    # 读取 SQL 文件
    with open(SQL_FILE, 'r', encoding='utf-8') as f:
        sql_content = f.read()
    
    # 连接数据库
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # 清空现有数据(保留表结构)
    print("清空现有数据...")
    cursor.execute("DELETE FROM tags")
    cursor.execute("DELETE FROM subcategories")
    cursor.execute("DELETE FROM categories")
    conn.commit()
    
    # 解析分类数据
    print("解析分类数据...")
    cats_pattern = r"INSERT INTO `cats`.*?VALUES\s*(.+?);"
    cats_match = re.search(cats_pattern, sql_content, re.DOTALL | re.IGNORECASE)
    
    # 分类映射: MySQL ID -> SQLite ID
    category_map = {}  # 一级分类映射
    subcategory_map = {}  # 二级分类映射
    
    if cats_match:
        cats_insert = "INSERT INTO cats VALUES " + cats_match.group(1)
        cats_rows = parse_insert_values(cats_insert)
        
        # 第一遍:创建所有一级分类 (pid=0)
        for row in cats_rows:
            cat_id, title, pid, sort_val, created_at, updated_at = row
            if pid == 0:  # 一级分类
                cursor.execute('''
                    INSERT INTO categories (name, display_name, sort_order)
                    VALUES (?, ?, ?)
                ''', (f"cat_{cat_id}", title, sort_val))
                sqlite_id = cursor.lastrowid
                category_map[cat_id] = sqlite_id
                print(f"  创建一级分类: {title} (ID: {cat_id} -> {sqlite_id})")
        
        # 第二遍:创建所有二级分类 (pid>0)
        for row in cats_rows:
            cat_id, title, pid, sort_val, created_at, updated_at = row
            if pid > 0:  # 二级分类
                parent_id = category_map.get(pid)
                if parent_id:
                    cursor.execute('''
                        INSERT INTO subcategories (category_id, name, display_name, sort_order)
                        VALUES (?, ?, ?, ?)
                    ''', (parent_id, f"subcat_{cat_id}", title, sort_val))
                    sqlite_id = cursor.lastrowid
                    subcategory_map[cat_id] = sqlite_id
                    print(f"  创建二级分类: {title} (ID: {cat_id} -> {sqlite_id}, 父: {pid})")
        
        conn.commit()
    
    # 解析提示词数据
    print("\n解析提示词数据...")
    prompts_pattern = r"INSERT INTO `prompts`.*?VALUES\s*(.+?)(?:;|\nINSERT)"
    prompts_matches = re.finditer(prompts_pattern, sql_content, re.DOTALL | re.IGNORECASE)
    
    total_tags = 0
    for match in prompts_matches:
        prompts_insert = "INSERT INTO prompts VALUES " + match.group(1)
        prompts_rows = parse_insert_values(prompts_insert)
        
        for row in prompts_rows:
            prompt_id, cat_id, en, zh, sort_val, example_img, created_at, updated_at = row
            
            # 查找对应的二级分类ID
            sqlite_subcat_id = subcategory_map.get(cat_id)
            if sqlite_subcat_id:
                # 插入标签
                cursor.execute('''
                    INSERT INTO tags (subcategory_id, display_name, value, sort_order)
                    VALUES (?, ?, ?, ?)
                ''', (sqlite_subcat_id, zh, en if en else zh, sort_val))
                total_tags += 1
                
                if total_tags % 100 == 0:
                    print(f"  已导入 {total_tags} 个标签...")
    
    conn.commit()
    print(f"\n✅ 数据导入完成!")
    print(f"  - 一级分类: {len(category_map)} 个")
    print(f"  - 二级分类: {len(subcategory_map)} 个")
    print(f"  - 标签: {total_tags} 个")
    
    # 验证数据
    cursor.execute("SELECT COUNT(*) FROM categories")
    cat_count = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM subcategories")
    subcat_count = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM tags")
    tag_count = cursor.fetchone()[0]
    
    print(f"\n数据库统计:")
    print(f"  - 一级分类: {cat_count}")
    print(f"  - 二级分类: {subcat_count}")
    print(f"  - 标签: {tag_count}")
    
    conn.close()


if __name__ == "__main__":
    import_data()
