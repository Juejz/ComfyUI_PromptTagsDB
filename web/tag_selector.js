import { app } from "../../scripts/app.js";

// 添加全局 CSS 样式，使用 !important 确保优先级
const style = document.createElement('style');
style.textContent = `
    body.tag-selector-pointer-active,
    body.tag-selector-pointer-active canvas {
        cursor: pointer !important;
    }
`;
document.head.appendChild(style);

// 全局变量存储所有标签选择器节点
const tagSelectorNodes = new Set();

app.registerExtension({
    name: "PromptTagsDB.TagSelector",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name === "PromptTagSelectorNode") {
            const onNodeCreated = nodeType.prototype.onNodeCreated;
            
            nodeType.prototype.onNodeCreated = function() {
                const ret = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
                
                // 设置节点初始大小：宽度400，高度460（增加底部已选标签区域）
                this.size = [400, 460];
                
                // 初始化
                this.selectedTagsSet = new Set();
                this.selectedTagsMap = new Map(); // 存储标签 value -> label 的映射
                this.tagButtons = []; // 存储按钮信息
                this.subcategories = []; // 二级分类列表
                this.currentCategory = null; // 当前分类
                this.currentSubcategory = null; // 当前选中的二级分类
                this.stateRestored = false; // 标记是否已恢复状态
                this.scrollY = 0; // 标签区域滚动偏移量
                this.maxScrollY = 0; // 最大滚动值
                this.navScrollY = 0; // 导航区域滚动偏移量
                this.maxNavScrollY = 0; // 导航区域最大滚动值
                this.isDraggingScrollbar = false; // 是否正在拖动滚动条
                this.isDraggingNavScrollbar = false; // 是否正在拖动导航滚动条
                this.selectedScrollY = 0; // 已选标签区域滚动偏移量
                this.maxSelectedScrollY = 0; // 已选标签区域最大滚动值
                this.isDraggingSelectedScrollbar = false; // 是否正在拖动已选标签滚动条
                this.hoveredSelectedScrollbar = false; // 已选标签滚动条悬停状态
                this.hoveredSelectedTag = null; // 悬停的已选标签
                
                // 双击复制相关变量
                this.lastClickTime = 0;
                this.lastClickedButton = null;
                this.doubleClickDelay = 300; // 300ms 内的两次点击认为是双击
                this.singleClickTimer = null; // 单击延迟执行定时器
                
                // Toast 提示相关变量
                this.toastMessage = "";
                this.toastOpacity = 0;
                this.toastTimer = null;
                
                // 找到所有 widgets
                const categoryWidget = this.widgets.find(w => w.name === "category");
                const tagsWidget = this.widgets.find(w => w.name === "tags");
                const separatorWidget = this.widgets.find(w => w.name === "separator");
                const selectedWidget = this.widgets.find(w => w.name === "selected");
                
                if (!tagsWidget) return ret;
                
                // 恢复已选标签状态
                this.restoreSelectedState = () => {
                    if (this.stateRestored) return;
                    
                    if (selectedWidget && selectedWidget.value) {
                        const savedTags = selectedWidget.value.split(",").map(t => t.trim()).filter(t => t);
                        if (savedTags.length > 0) {
                            this.selectedTagsSet.clear();
                            // 处理两种格式：
                            // 1. 新格式: "label::value" (包含中文名)
                            // 2. 旧格式: "value" (只有英文名)
                            savedTags.forEach(tag => {
                                if (tag.includes('::')){
 // 新格式，包含 label 和 value
                                    const parts = tag.split('::');
                                    if (parts.length === 2) {
                                        const label = parts[0];
                                        const value = parts[1];
                                        this.selectedTagsSet.add(value);
                                        this.selectedTagsMap.set(value, label); // 恢复 label 映射
                                    }
                                } else {
                                    // 旧格式，只有 value
                                    this.selectedTagsSet.add(tag);
                                    // 尝试从当前 tagButtons 恢复 label
                                }
                            });
                            // 尝试从当前 tagButtons 恢复缺失的 label 映射
                            this.updateSelectedTagsMap();
                            this.stateRestored = true;
                        }
                    }
                };
                
                // 更新已选标签的 label 映射
                this.updateSelectedTagsMap = () => {
                    if (!this.tagButtons || this.tagButtons.length === 0) return;
                    
                    // 遍历所有标签按钮,更新映射
                    this.tagButtons.forEach(btn => {
                        if (btn.type === 'tag' && this.selectedTagsSet.has(btn.value)) {
                            this.selectedTagsMap.set(btn.value, btn.label);
                        }
                    });
                };
                
                // 隐藏 tags, separator, selected（保留 database 和 category 显示）
                this.widgets.forEach(w => {
                    if (w.name === "tags" || w.name === "separator" || w.name === "selected") {
                        w.computeSize = () => [0, 0];
                        w.type = "hidden";
                        // 强制不绘制
                        w.draw = function() {};
                        w.mouse = function() { return false; };
                    }
                });
                
                // 解析标签
                this.parseTagButtons = () => {
                    const tagsValue = tagsWidget.value || "";
                    //console.log('[PromptTagsDB] parseTagButtons - tagsValue:', tagsValue.substring(0, 200));
                    const tagPairs = tagsValue.split(",").map(t => t.trim()).filter(t => t);
                    
                    this.tagButtons = [];
                    this.subcategories = []; // 重置二级分类列表
                    let currentSubcategory = null;
                    
                    // 初始化鼠标悬停状态
                    this.hoveredNavButton = null;
                    this.hoveredTagButton = null;
                    this.hoveredScrollbar = false;
                    this.hoveredNavScrollbar = false;
                    
                    tagPairs.forEach(pair => {
                        // 检查是否是二级分类标记 [分类名]
                        if (pair.startsWith('[') && pair.endsWith(']')) {
                            currentSubcategory = pair.substring(1, pair.length - 1);
                            // 添加到二级分类列表
                            if (!this.subcategories.includes(currentSubcategory)) {
                                this.subcategories.push(currentSubcategory);
                            }
                            // 添加分组标题
                            this.tagButtons.push({
                                type: 'subcategory',
                                label: currentSubcategory,
                                value: null
                            });
                            return;
                        }
                        
                        const parts = pair.split(":");
                        if (parts.length !== 2) return;
                        
                        const label = parts[0].trim();
                        const value = parts[1].trim();
                        if (!label || !value) return;
                        
                        this.tagButtons.push({
                            type: 'tag',
                            label,
                            value,
                            subcategory: currentSubcategory
                        });
                    });
                    
                    console.log('[PromptTagsDB] parseTagButtons - 解析到', this.tagButtons.length, '个按钮,', this.subcategories.length, '个二级分类');
                    
                    // 重置滚动位置
                    this.scrollY = 0;
                    
                    // 根据标签数量自动调整节点高度
                    this.updateNodeSize();
                };
                
                // 计算并更新节点大小
                this.updateNodeSize = () => {
                    // 不再自动设置固定高度，使用用户调整的高度
                    // 只计算内容高度和导航高度用于滚动
                    this.calculateContentHeight();
                    this.calculateNavContentHeight();
                    this.calculateSelectedContentHeight();
                };
                
                // 计算内容总高度
                this.calculateContentHeight = () => {
                    if (!this.tagButtons || this.tagButtons.length === 0) {
                        this.contentHeight = 0;
                        this.maxScrollY = 0;
                        return;
                    }
                    
                    const padding = 10;
                    const btnHeight = 25; // 缩小按钮高度
                    const gap = 6; // 缩小间距
                    const subcategoryHeight = 30; // 二级分类标题高度
                    const availableWidth = this.size[0] - padding * 2;
                    
                    let currentRowWidth = 0;
                    let totalHeight = 0;
                    let isFirstInRow = true;
                    
                    this.tagButtons.forEach(btn => {
                        if (btn.type === 'subcategory') {
                            // 保存分类标题的内容位置（相对于内容顶部，不包含滚动）
                            if (!isFirstInRow) {
                                totalHeight += btnHeight + gap;
                            }
                            btn.contentYPosition = totalHeight + padding; // 记录内容位置
                            
                            // 二级分类标题：换行并添加标题高度
                            totalHeight += subcategoryHeight;
                            currentRowWidth = 0;
                            isFirstInRow = true;
                            return;
                        }
                        
                        // 计算按钮宽度
                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        ctx.font = '12px Arial'; // 缩小字体
                        const textWidth = ctx.measureText(btn.label).width;
                        const btnWidth = textWidth + 16; // 缩小内边距
                        
                        // 检查是否需要换行
                        if (currentRowWidth + btnWidth > availableWidth && !isFirstInRow) {
                            totalHeight += btnHeight + gap;
                            currentRowWidth = btnWidth + gap;
                            isFirstInRow = false;
                        } else {
                            currentRowWidth += btnWidth + gap;
                            isFirstInRow = false;
                        }
                    });
                    
                    // 加上最后一行的高度
                    if (!isFirstInRow) {
                        totalHeight += btnHeight + gap;
                    }
                    
                    totalHeight += padding; // 底部边距
                    
                    this.contentHeight = totalHeight;
                    // 计算最大滚动值（内容高度 - 可视区域高度）
                    const navY = 105; // database(30px) + category(30px) + 间距(45px) = 105px
                    const navHeight = 50;
                    const selectedAreaHeight = 70; // 已选标签区域高度
                    const scrollAreaHeight = this.size[1] - navY - navHeight - selectedAreaHeight - 5; // 减去已选区域和分隔线
                    this.maxScrollY = Math.max(0, this.contentHeight - scrollAreaHeight);
                };
                
                // 计算导航区域内容高度
                this.calculateNavContentHeight = () => {
                    if (!this.subcategories || this.subcategories.length === 0) {
                        this.navContentHeight = 0;
                        this.maxNavScrollY = 0;
                        return;
                    }
                    
                    const navPadding = 5;
                    const navBtnGap = 5;
                    const navBtnHeight = 20;
                    const availableWidth = this.size[0] - navPadding * 2;
                    
                    let navX = 0;
                    let navY = 5; // 初始 Y 位置
                    
                    // 创建临时 canvas 用于测量文本
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    ctx.font = '11px Arial';
                    
                    this.subcategories.forEach(subcat => {
                        // 计算该分类下选中的标签数量
                        let selectedCount = 0;
                        if (this.tagButtons) {
                            selectedCount = this.tagButtons.filter(btn => 
                                btn.type === 'tag' && 
                                btn.subcategory === subcat && 
                                this.selectedTagsSet.has(btn.value)
                            ).length;
                        }
                        
                        // 构建显示文本
                        const displayText = selectedCount > 0 ? `${subcat}(${selectedCount})` : subcat;
                        const textWidth = ctx.measureText(displayText).width;
                        const navBtnWidth = textWidth + 12;
                        
                        // 检查是否需要换行
                        if (navX + navBtnWidth > availableWidth && navX > 0) {
                            navX = 0;
                            navY += navBtnHeight + 5;
                        }
                        
                        navX += navBtnWidth + navBtnGap;
                    });
                    
                    // 加上最后一行的高度
                    navY += navBtnHeight + 5;
                    
                    this.navContentHeight = navY;
                    // 导航区域固定高度 50px
                    const navAreaHeight = 50;
                    this.maxNavScrollY = Math.max(0, this.navContentHeight - navAreaHeight);
                };
                
                // 计算已选标签区域内容高度
                this.calculateSelectedContentHeight = () => {
                    if (!this.selectedTagsSet || this.selectedTagsSet.size === 0) {
                        this.selectedContentHeight = 0;
                        this.maxSelectedScrollY = 0;
                        return;
                    }
                    
                    const padding = 5;
                    const btnHeight = 22;
                    const gap = 5;
                    const availableWidth = this.size[0] - padding * 2 - 8; // 减去滚动条空间
                    
                    let currentRowWidth = 0;
                    let totalHeight = padding;
                    let isFirstInRow = true;
                    
                    // 创建临时 canvas 用于测量文本
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    ctx.font = '11px Arial';
                    
                    // 遍历已选标签，计算布局
                    this.selectedTagsSet.forEach(value => {
                        // 优先从 Map 中获取保存的 label,其次从 tagButtons 查找,最后使用 value
                        let label = this.selectedTagsMap.get(value);
                        if (!label) {
                            const tagBtn = this.tagButtons ? this.tagButtons.find(btn => btn.type === 'tag' && btn.value === value) : null;
                            label = tagBtn ? tagBtn.label : value;
                            // 如果找到了 label,更新到 Map 中
                            if (tagBtn) {
                                this.selectedTagsMap.set(value, tagBtn.label);
                            }
                        }
                        
                        // 计算按钮宽度（文本 + × 按钮 + 内边距）
                        const textWidth = ctx.measureText(label).width;
                        const btnWidth = textWidth + 25; // 文本 + × 图标 + 边距
                        
                        // 检查是否需要换行
                        if (currentRowWidth + btnWidth > availableWidth && !isFirstInRow) {
                            totalHeight += btnHeight + gap;
                            currentRowWidth = btnWidth + gap;
                            isFirstInRow = false;
                        } else {
                            currentRowWidth += btnWidth + gap;
                            isFirstInRow = false;
                        }
                    });
                    
                    // 加上最后一行的高度
                    if (!isFirstInRow) {
                        totalHeight += btnHeight + gap;
                    }
                    
                    totalHeight += padding; // 底部边距
                    
                    this.selectedContentHeight = totalHeight;
                    // 已选标签区域固定高度 70px
                    const selectedAreaHeight = 70;
                    this.maxSelectedScrollY = Math.max(0, this.selectedContentHeight - selectedAreaHeight);
                };
                
                // 加载指定分类的标签
                this.loadTagsForCategory = async (category, database) => {
                    try {
                        // 获取当前数据库
                        const databaseWidget = this.widgets.find(w => w.name === "database");
                        const currentDb = database || (databaseWidget ? databaseWidget.value : null);
                        
                        console.log('[PromptTagsDB] 正在加载分类标签:', category, ', 数据库:', currentDb);
                        // 调用后端 API 获取标签 - 使用 v2 API
                        const response = await fetch('/prompt_tags_db/load_tags', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ category, database: currentDb })
                        });
                        
                        console.log('[PromptTagsDB] API 响应状态:', response.status);
                        
                        if (response.ok) {
                            const data = await response.json();
                            // console.log('[PromptTagsDB] 获取到标签数据:', data);
                            if (data.tags) {
                                tagsWidget.value = data.tags;
                                this.currentCategory = category;
                                this.currentDatabase = currentDb;
                                // 重新解析按钮
                                this.parseTagButtons();
                                // 更新已选标签的 label 映射
                                this.updateSelectedTagsMap();
                                // 强制重绘
                                if (app.graph) {
                                    app.graph.setDirtyCanvas(true, true);
                                }
                            }
                        } else {
                            console.error('[PromptTagsDB] API返回错误:', response.status);
                        }
                    } catch (e) {
                        console.error('[PromptTagsDB] 加载标签失败:', e);
                    }
                };
                
                // 初始加载当前分类的标签
                const databaseWidget = this.widgets.find(w => w.name === "database");
                if (categoryWidget && databaseWidget) {
                    const initialCategory = categoryWidget.value;
                    const initialDatabase = databaseWidget.value;
                    //console.log('[PromptTagsDB] 节点创建 - 初始分类:', initialCategory, ', 数据库:', initialDatabase);
                    this.currentCategory = initialCategory; // 设置当前分类
                    this.currentDatabase = initialDatabase; // 设置当前数据库
                    this.loadTagsForCategory(initialCategory, initialDatabase);
                }
                
                // 尝试恢复状态
                this.restoreSelectedState();
                
                // 在节点配置后延迟恢复状态（确保widget值已加载）
                setTimeout(() => {
                    this.restoreSelectedState();
                    
                    if (categoryWidget) {
                        const category = categoryWidget.value;
                        // console.log('setTimeout - 延迟加载分类:', category);
                        if (category !== this.currentCategory || !this.tagButtons || this.tagButtons.length === 0) {
                            this.loadTagsForCategory(category);
                        }
                    }
                    
                    // 强制重绘以显示恢复的状态
                    if (app.graph) {
                        app.graph.setDirtyCanvas(true, true);
                    }
                }, 100);
                
                // 监听分类和数据库切换 - 使用 onPropertyChanged
                const originalOnPropertyChanged = this.onPropertyChanged;
                this.onPropertyChanged = function(name, value) {
                    if (originalOnPropertyChanged) {
                        originalOnPropertyChanged.call(this, name, value);
                    }
                    
                    // 监听数据库切换
                    if (name === "database" && value !== this.currentDatabase) {
                        console.log('onPropertyChanged - 数据库切换到:', value);
                        
                        // 加载新数据库的分类列表
                        this.updateCategoriesForDatabase(value);
                    }
                    
                    if (name === "category" && value !== this.currentCategory) {
                        // console.log('onPropertyChanged - 分类切换到:', value);
                        
                        // 加载对应的标签
                        this.loadTagsForCategory(value);
                        
                        // 不清空已选标签，保留之前的选择
                        // this.selectedTagsSet.clear();  // 注释掉这行
                        // if (selectedWidget) selectedWidget.value = "";  // 注释掉这行
                    }
                };
                
                // 更新指定数据库的分类列表
                this.updateCategoriesForDatabase = async (database) => {
                    try {
                        console.log('[PromptTagsDB] 更新数据库分类列表:', database);
                        
                        // 调用 API 获取指定数据库的分类列表
                        const response = await fetch(`/prompt_tags_db/categories_list?database=${encodeURIComponent(database)}`);
                        
                        if (response.ok) {
                            const data = await response.json();
                            if (data.categories && data.categories.length > 0) {
                                const categoryWidget = this.widgets.find(w => w.name === "category");
                                if (categoryWidget) {
                                    // 保存当前的 category 值
                                    const oldCategory = categoryWidget.value;
                                    
                                    // 更新 category widget 的选项
                                    categoryWidget.options = { values: data.categories };
                                    
                                    // 检查旧的 category 是否在新列表中
                                    const newCategory = data.categories.includes(oldCategory) 
                                        ? oldCategory 
                                        : data.categories[0];
                                    
                                    // 设置新的 category 值
                                    categoryWidget.value = newCategory;
                                    
                                    // 触发 widget 的变化回调（确保 ComfyUI 知道值已更改）
                                    if (categoryWidget.callback) {
                                        categoryWidget.callback(newCategory);
                                    }
                                    
                                    // ⭐ 关键修改: 即使分类名相同,也要重新加载标签(因为数据库变了)
                                    // 强制重置 currentCategory,使 loadTagsForCategory 一定会执行
                                    this.currentCategory = null;
                                    this.currentDatabase = database;
                                    // 加载新数据库的标签
                                    await this.loadTagsForCategory(newCategory, database);
                                    
                                    // 强制重绘节点
                                    if (app.graph) {
                                        app.graph.setDirtyCanvas(true, true);
                                    }
                                }
                            }
                        } else {
                            console.error('[PromptTagsDB] 获取分类列表失败:', response.status);
                        }
                    } catch (e) {
                        console.error('[PromptTagsDB] 更新分类列表失败:', e);
                    }
                };
                
                // 监听 database widget 的值变化
                if (databaseWidget) {
                    const origDbCallback = databaseWidget.callback;
                    databaseWidget.callback = () => {
                        if (origDbCallback) {
                            origDbCallback.apply(databaseWidget, arguments);
                        }
                        const newDatabase = databaseWidget.value;
                        console.log('databaseWidget.callback - 数据库切换到:', newDatabase);
                        if (newDatabase !== this.currentDatabase) {
                            // 加载新数据库的分类列表
                            this.updateCategoriesForDatabase(newDatabase);
                        }
                    };
                }
                
                // 监听 category widget 的值变化
                if (categoryWidget) {
                    const origCallback = categoryWidget.callback;
                    categoryWidget.callback = () => {
                        if (origCallback) {
                            origCallback.apply(categoryWidget, arguments);
                        }
                        const newCategory = categoryWidget.value;
                        // console.log('categoryWidget.callback - 分类变为:', newCategory);
                        if (newCategory !== this.currentCategory) {
                            this.loadTagsForCategory(newCategory);
                            // 不清空已选标签，保留之前的选择
                            // this.selectedTagsSet.clear();  // 注释掉这行
                            // if (selectedWidget) selectedWidget.value = "";  // 注释掉这行
                        }
                    };
                }
                
                // 监听tags变化
                const origCallback = tagsWidget.callback;
                tagsWidget.callback = () => {
                    if (origCallback) origCallback.apply(this, arguments);
                    this.parseTagButtons();
                };
                
                return ret;
            };
            
            // 不再使用单节点的滚轮监听器，改用全局拦截器
            // （全局拦截器在文件末尾的 setupGlobalWheelInterceptor 函数中设置）
            
            // 不在这里添加到集合，等到第一次绘制时再添加（那时 pos 和 size 已初始化）
            
            // 禁用节点缓存，强制每次都重新绘制
            this.flags = this.flags || {};
            this.flags.allow_interaction = true;
            // 设置为始终重绘
            Object.defineProperty(this, 'is_dirty', {
                get: function() { return true; },
                set: function(v) { /* 忽略 */ },
                configurable: true
            });
            
            // 监听节点大小变化
            const onResize = nodeType.prototype.onResize;
            nodeType.prototype.onResize = function(size) {
                //console.log('[PromptTagsDB] onResize 被调用, size:', size);
                
                if (onResize) {
                    onResize.apply(this, arguments);
                }
                
                // 节点大小变化，重新计算布局
                if (this.calculateContentHeight) {
                    this.calculateContentHeight();
                }
                if (this.calculateNavContentHeight) {
                    this.calculateNavContentHeight();
                }
                
                // 强制重绘
                if (app.graph) {
                    app.graph.setDirtyCanvas(true, true);
                }
            };
            
            // 使用 setSize 拦截（LiteGraph 更常用）
            const originalSetSize = nodeType.prototype.setSize;
            nodeType.prototype.setSize = function(size) {
                if (originalSetSize) {
                    originalSetSize.apply(this, arguments);
                }
                
                // 标记需要重新计算布局
                this._needsLayoutRecalc = true;
                
                // 清除缓存的渲染纹理（强制重新绘制）
                if (this._tempCanvas) {
                    delete this._tempCanvas;
                }
                if (this._cachedCanvas) {
                    delete this._cachedCanvas;
                }
                
                // 节点大小变化，重新计算布局
                if (this.calculateContentHeight) {
                    this.calculateContentHeight();
                }
                if (this.calculateNavContentHeight) {
                    this.calculateNavContentHeight();
                }
                
                // 强制重绘 - 清空缓存并标记画布为脏
                this.flags = this.flags || {};
                this.flags.collapsed = false; // 确保不是折叠状态
                
                const triggerRedraw = () => {
                    if (app.graph) {
                        // 使用 change 参数强制完全重绘
                        app.graph.change();
                        app.graph.setDirtyCanvas(true, true);
                    }
                    if (app.canvas) {
                        app.canvas.setDirty(true, true);
                        app.canvas.draw(true, true);
                    }
                };
                
                // 立即重绘
                triggerRedraw();
                // 在下一帧再次重绘
                requestAnimationFrame(triggerRedraw);
                // 再延迟一点重绘，确保生效
                setTimeout(triggerRedraw, 10);
            };
            
            // 清理事件监听器
            const onRemoved = nodeType.prototype.onRemoved;
            nodeType.prototype.onRemoved = function() {
                // 从全局集合移除
                tagSelectorNodes.delete(this);
                
                if (onRemoved) {
                    return onRemoved.apply(this, arguments);
                }
            };
            
            // 绘制按钮
            const onDrawForeground = nodeType.prototype.onDrawForeground;
            nodeType.prototype.onDrawForeground = function(ctx) {
                if (onDrawForeground) {
                    onDrawForeground.apply(this, arguments);
                }
                
            // 第一次绘制时将节点添加到集合（此时 pos 和 size 已初始化）
                if (!this._addedToGlobalSet && this.pos && this.size) {
                    tagSelectorNodes.add(this);
                    this._addedToGlobalSet = true;
                    // console.log('[PromptTagsDB] 节点已添加到全局集合, 总数:', tagSelectorNodes.size);
                }
                
                // 每次绘制前检测大小是否变化
                if (!this._lastDrawSize || this._lastDrawSize[0] !== this.size[0] || this._lastDrawSize[1] !== this.size[1]) {
                    // 大小变化，重新计算布局
                    if (this.calculateContentHeight) {
                        this.calculateContentHeight();
                    }
                    if (this.calculateNavContentHeight) {
                        this.calculateNavContentHeight();
                    }
                    this._lastDrawSize = [this.size[0], this.size[1]];
                }
                
                // 尝试恢复状态（首次绘制时）
                if (this.restoreSelectedState) {
                    this.restoreSelectedState();
                }
                
                // 检查分类是否变化（每次绘制前检查）
                const categoryWidget = this.widgets?.find(w => w.name === "category");
                if (categoryWidget && this.currentCategory !== categoryWidget.value) {
                    const newCategory = categoryWidget.value;
                    this.loadTagsForCategory(newCategory);
                    return;
                }
                
                if (!this.tagButtons || this.tagButtons.length === 0) return;
                
                ctx.save();
                
                // ========== 绘制二级分类导航条 ==========
                const navY = 105; // database widget(30px) + category widget(30px) + 间距(45px)
                const navHeight = 50; // 导航区域固定高度（两行）
                
                // 导航条背景
                ctx.fillStyle = "#2a2a2a";
                ctx.fillRect(0, navY, this.size[0], navHeight);
                
                // 裁剪导航区域（限制绘制范围）
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, navY, this.size[0] - 8, navHeight); // 留出滚动条空间
                ctx.clip();
                
                // 绘制导航按钮（支持滚动）
                if (this.subcategories && this.subcategories.length > 0) {
                    const navPadding = 5;
                    const navBtnGap = 5;
                    const navBtnHeight = 20;
                    let navX = navPadding;
                    let navYPos = navY + 5 - this.navScrollY; // 应用导航滚动偏移
                    
                    ctx.font = "11px Arial";
                    this.navButtons = []; // 重置导航按钮列表
                    
                    this.subcategories.forEach((subcat, index) => {
                        // 计算该分类下选中的标签数量
                        let selectedCount = 0;
                        if (this.tagButtons) {
                            selectedCount = this.tagButtons.filter(btn => 
                                btn.type === 'tag' && 
                                btn.subcategory === subcat && 
                                this.selectedTagsSet.has(btn.value)
                            ).length;
                        }
                        
                        // 构建显示文本：分类名 + 选中数量
                        const displayText = selectedCount > 0 ? `${subcat}(${selectedCount})` : subcat;
                        const textWidth = ctx.measureText(displayText).width;
                        const navBtnWidth = textWidth + 12;
                        
                        // 检查是否需要换行
                        if (navX + navBtnWidth > this.size[0] - navPadding - 8 && navX > navPadding) {
                            navX = navPadding;
                            navYPos += navBtnHeight + 5;
                        }
                        
                        // 是否选中
                        const isActive = this.currentSubcategory === subcat;
                        const isHovered = this.hoveredNavButton && this.hoveredNavButton.subcategory === subcat;
                        
                        // 绘制导航按钮背景（悬停时变亮）
                        if (isActive) {
                            ctx.fillStyle = "#2196F3"; // 高亮颜色
                        } else if (isHovered) {
                            ctx.fillStyle = "#555"; // 悬停时变亮
                        } else {
                            ctx.fillStyle = "#444";
                        }
                        this.roundRect(ctx, navX, navYPos, navBtnWidth, navBtnHeight, 3);
                        ctx.fill();
                        
                        // 悬停时绘制边框
                        if (isHovered && !isActive) {
                            ctx.strokeStyle = "#777";
                            ctx.lineWidth = 1;
                            this.roundRect(ctx, navX, navYPos, navBtnWidth, navBtnHeight, 3);
                            ctx.stroke();
                        }
                        
                        // 绘制文本（包含选中数量）
                        ctx.fillStyle = isActive ? "#fff" : "#ddd";
                        ctx.textAlign = "center";
                        ctx.textBaseline = "middle";
                        ctx.fillText(displayText, navX + navBtnWidth / 2, navYPos + navBtnHeight / 2);
                        
                        // 保存导航按钮位置（用于点击检测）
                        this.navButtons[index] = {
                            subcategory: subcat,
                            rect: { x: navX, y: navYPos, width: navBtnWidth, height: navBtnHeight }
                        };
                        
                        navX += navBtnWidth + navBtnGap;
                    });
                }
                
                ctx.restore(); // 恢复裁剪
                
                // 绘制导航滚动条（悬停时变亮）
                if (this.maxNavScrollY > 0) {
                    const navScrollBarWidth = 6;
                    const navScrollBarHeight = (navHeight / this.navContentHeight) * navHeight;
                    const navScrollBarY = navY + (this.navScrollY / this.maxNavScrollY) * (navHeight - navScrollBarHeight);
                    
                    ctx.fillStyle = this.hoveredNavScrollbar ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 255, 255, 0.3)";
                    this.roundRect(ctx, this.size[0] - navScrollBarWidth - 2, navScrollBarY, navScrollBarWidth, navScrollBarHeight, 3);
                    ctx.fill();
                }
                
                // 绘制导航和内容区域的分隔线
                ctx.strokeStyle = "#555";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(0, navY + navHeight);
                ctx.lineTo(this.size[0], navY + navHeight);
                ctx.stroke();
                
                // ========== 绘制滚动区域 ==========
                const scrollAreaY = navY + navHeight;
                const selectedAreaHeight = 70; // 已选标签区域高度
                const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5; // 减去已选区域和分隔线
                
                // 裁剪区域（限制绘制范围）
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, scrollAreaY, this.size[0], scrollAreaHeight);
                ctx.clip();
                
                // 绘制标签按钮
                const padding = 10;
                const btnPadding = 8;
                const btnHeight = 25;
                const gap = 6;
                
                let x = padding;
                let y = scrollAreaY + padding - this.scrollY; // 应用滚动偏移
                
                this.tagButtons.forEach((btn, index) => {
                    // 如果是二级分类标题
                    if (btn.type === 'subcategory') {
                        // 换行并绘制分类标题
                        if (x > padding) {
                            x = padding;
                            y += btnHeight + gap;
                        }
                        
                        // 绘制分类标题 - 确保不超出边界
                        ctx.fillStyle = "#888";
                        ctx.font = "bold 12px Arial";
                        ctx.textAlign = "left";
                        ctx.textBaseline = "middle";
                        
                        // 计算标题宽度，如果超出则裁剪文本
                        const maxTitleWidth = this.size[0] - padding * 2;
                        const titleText = btn.label;
                        const titleWidth = ctx.measureText(titleText).width;
                        
                        if (titleWidth > maxTitleWidth) {
                            // 文本超出，需要裁剪
                            ctx.save();
                            ctx.beginPath();
                            ctx.rect(x, y, maxTitleWidth, 24);
                            ctx.clip();
                            ctx.fillText(titleText, x, y + 12);
                            ctx.restore();
                        } else {
                            ctx.fillText(titleText, x, y + 12);
                        }
                        
                        x = padding;
                        y += 30;
                        return;
                    }
                    
                    // 绘制标签按钮
                    const isSelected = this.selectedTagsSet.has(btn.value);
                    const isHovered = this.hoveredTagButton === btn;
                    
                    // 计算文本宽度
                    ctx.font = "12px Arial";
                    const textWidth = ctx.measureText(btn.label).width;
                    const btnWidth = textWidth + btnPadding * 2;
                    
                    // 换行判断
                    if (x + btnWidth > this.size[0] - padding && x > padding) {
                        x = padding;
                        y += btnHeight + gap;
                    }
                    
                    // 绘制按钮背景（悬停时变亮）
                    if (isSelected) {
                        const gradient = ctx.createLinearGradient(x, y, x, y + btnHeight);
                        gradient.addColorStop(0, "#2196F3");
                        gradient.addColorStop(1, "#1976D2");
                        ctx.fillStyle = gradient;
                    } else if (isHovered) {
                        const gradient = ctx.createLinearGradient(x, y, x, y + btnHeight);
                        gradient.addColorStop(0, "#666"); // 悬停时变亮
                        gradient.addColorStop(1, "#555");
                        ctx.fillStyle = gradient;
                    } else {
                        const gradient = ctx.createLinearGradient(x, y, x, y + btnHeight);
                        gradient.addColorStop(0, "#555");
                        gradient.addColorStop(1, "#444");
                        ctx.fillStyle = gradient;
                    }
                    
                    this.roundRect(ctx, x, y, btnWidth, btnHeight, 4);
                    ctx.fill();
                    
                    // 绘制边框
                    if (isSelected) {
                        ctx.strokeStyle = "#2196F3";
                        ctx.lineWidth = 2;
                        this.roundRect(ctx, x, y, btnWidth, btnHeight, 4);
                        ctx.stroke();
                    } else if (isHovered) {
                        ctx.strokeStyle = "#888"; // 悬停时显示边框
                        ctx.lineWidth = 1;
                        this.roundRect(ctx, x, y, btnWidth, btnHeight, 4);
                        ctx.stroke();
                    }
                    
                    // 绘制文本
                    ctx.fillStyle = "white";
                    ctx.font = "12px Arial";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(btn.label, x + btnWidth / 2, y + btnHeight / 2);
                    
                    // 保存按钮位置信息（用于点击检测）
                    btn.rect = { x, y, width: btnWidth, height: btnHeight };
                    
                    x += btnWidth + gap;
                });
                
                ctx.restore(); // 恢复裁剪
                
                // 绘制滚动条（悬停时变亮）
                if (this.maxScrollY > 0) {
                    const scrollBarWidth = 6;
                    const scrollBarHeight = (scrollAreaHeight / this.contentHeight) * scrollAreaHeight;
                    const scrollBarY = scrollAreaY + (this.scrollY / this.maxScrollY) * (scrollAreaHeight - scrollBarHeight);
                    
                    ctx.fillStyle = this.hoveredScrollbar ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 255, 255, 0.3)";
                    this.roundRect(ctx, this.size[0] - scrollBarWidth - 2, scrollBarY, scrollBarWidth, scrollBarHeight, 3);
                    ctx.fill();
                }
                
                // ========== 绘制已选标签区域 ==========
                const selectedAreaY = scrollAreaY + scrollAreaHeight + 5; // 标签区域后 + 分隔线
                
                // 绘制分隔线
                ctx.strokeStyle = "#555";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(0, selectedAreaY - 3);
                ctx.lineTo(this.size[0], selectedAreaY - 3);
                ctx.stroke();
                
                // 绘制已选标签区域背景
                ctx.fillStyle = "#1a1a1a";
                ctx.fillRect(0, selectedAreaY, this.size[0], selectedAreaHeight);
                
                // 绘制标题
                ctx.fillStyle = "#888";
                ctx.font = "bold 11px Arial";
                ctx.textAlign = "left";
                ctx.textBaseline = "top";
                const titleText = `已选标签 (${this.selectedTagsSet.size})`;
                ctx.fillText(titleText, 5, selectedAreaY + 3);
                
                // 裁剪已选标签区域（限制绘制范围）
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, selectedAreaY + 18, this.size[0] - 8, selectedAreaHeight - 18); // 留出滚动条空间和标题空间
                ctx.clip();
                
                // 绘制已选标签按钮
                if (this.selectedTagsSet.size > 0) {
                    const padding = 5;
                    const btnHeight = 22;
                    const gap = 5;
                    let x = padding;
                    let y = selectedAreaY + 20 - this.selectedScrollY; // 应用滚动偏移
                    
                    ctx.font = "11px Arial";
                    this.selectedTagButtons = []; // 重置已选标签按钮列表
                    
                    this.selectedTagsSet.forEach(value => {
                        // 优先从 Map 中获取保存的 label,其次从 tagButtons 查找,最后使用 value
                        let label = this.selectedTagsMap.get(value);
                        if (!label) {
                            const tagBtn = this.tagButtons ? this.tagButtons.find(btn => btn.type === 'tag' && btn.value === value) : null;
                            label = tagBtn ? tagBtn.label : value;
                            // 如果找到了 label,更新到 Map 中
                            if (tagBtn) {
                                this.selectedTagsMap.set(value, tagBtn.label);
                            }
                        }
                        
                        // 计算按钮宽度
                        const textWidth = ctx.measureText(label).width;
                        const btnWidth = textWidth + 25; // 文本 + × 图标 + 边距
                        
                        // 换行判断
                        if (x + btnWidth > this.size[0] - padding - 8 && x > padding) {
                            x = padding;
                            y += btnHeight + gap;
                        }
                        
                        // 检查是否悬停
                        const isHovered = this.hoveredSelectedTag && this.hoveredSelectedTag.value === value;
                        
                        // 绘制按钮背景（蓝色，悬停时变亮）
                        if (isHovered) {
                            ctx.fillStyle = "#2196F3"; // 悬停时变亮
                        } else {
                            ctx.fillStyle = "#1976D2"; // 正常蓝色
                        }
                        this.roundRect(ctx, x, y, btnWidth, btnHeight, 4);
                        ctx.fill();
                        
                        // 绘制文本
                        ctx.fillStyle = "white";
                        ctx.textAlign = "left";
                        ctx.textBaseline = "middle";
                        ctx.fillText(label, x + 5, y + btnHeight / 2);
                        
                        // 绘制 × 按钮
                        ctx.font = "bold 14px Arial";
                        ctx.fillStyle = isHovered ? "#fff" : "rgba(255, 255, 255, 0.8)";
                        ctx.textAlign = "center";
                        ctx.fillText("×", x + btnWidth - 10, y + btnHeight / 2);
                        ctx.font = "11px Arial"; // 恢复字体
                        
                        // 保存按钮位置信息（用于点击检测）
                        this.selectedTagButtons.push({
                            value,
                            label,
                            rect: { x, y, width: btnWidth, height: btnHeight }
                        });
                        
                        x += btnWidth + gap;
                    });
                }
                
                ctx.restore(); // 恢复裁剪
                
                // 绘制已选标签滚动条（悬停时变亮）
                if (this.maxSelectedScrollY > 0) {
                    const selectedScrollBarWidth = 6;
                    const selectedScrollBarHeight = ((selectedAreaHeight - 18) / this.selectedContentHeight) * (selectedAreaHeight - 18);
                    const selectedScrollBarY = selectedAreaY + 18 + (this.selectedScrollY / this.maxSelectedScrollY) * (selectedAreaHeight - 18 - selectedScrollBarHeight);
                    
                    ctx.fillStyle = this.hoveredSelectedScrollbar ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 255, 255, 0.3)";
                    this.roundRect(ctx, this.size[0] - selectedScrollBarWidth - 2, selectedScrollBarY, selectedScrollBarWidth, selectedScrollBarHeight, 3);
                    ctx.fill();
                }
                
                // 绘制 Toast 提示
                if (this.toastOpacity > 0 && this.toastMessage) {
                    const toastPadding = 15;
                    const toastHeight = 40;
                    ctx.font = "14px Arial";
                    const textWidth = ctx.measureText(this.toastMessage).width;
                    const toastWidth = textWidth + toastPadding * 2;
                    
                    // Toast 位置：标签内容区域中间（避开 widget 控件）
                    const navY = 105; // database(30px) + category(30px) + 间距(45px)
                    const navHeight = 50;
                    const scrollAreaY = navY + navHeight; // 标签内容区域起始位置
                    const contentAreaHeight = this.size[1] - scrollAreaY; // 内容区域高度
                    
                    const toastX = (this.size[0] - toastWidth) / 2;
                    const toastY = scrollAreaY + (contentAreaHeight - toastHeight) / 2; // 内容区域垂直居中
                    
                    // 绘制阴影
                    ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
                    ctx.shadowBlur = 10;
                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 2;
                    
                    // 绘制背景
                    ctx.fillStyle = `rgba(76, 175, 80, ${this.toastOpacity})`; // 绿色背景
                    this.roundRect(ctx, toastX, toastY, toastWidth, toastHeight, 6);
                    ctx.fill();
                    
                    // 清除阴影
                    ctx.shadowColor = "transparent";
                    ctx.shadowBlur = 0;
                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 0;
                    
                    // 绘制文本
                    ctx.fillStyle = `rgba(255, 255, 255, ${this.toastOpacity})`;
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(this.toastMessage, toastX + toastWidth / 2, toastY + toastHeight / 2);
                }
                
                ctx.restore();
            };
            
            // 圆角矩形辅助函数
            nodeType.prototype.roundRect = function(ctx, x, y, width, height, radius) {
                ctx.beginPath();
                ctx.moveTo(x + radius, y);
                ctx.lineTo(x + width - radius, y);
                ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
                ctx.lineTo(x + width, y + height - radius);
                ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
                ctx.lineTo(x + radius, y + height);
                ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
                ctx.lineTo(x, y + radius);
                ctx.quadraticCurveTo(x, y, x + radius, y);
                ctx.closePath();
            };
            
            // 复制文本到剪贴板
            nodeType.prototype.copyToClipboard = async function(text) {
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(text);
                        return true;
                    } else {
                        // 备用方案：使用 execCommand
                        const textArea = document.createElement('textarea');
                        textArea.value = text;
                        textArea.style.position = 'fixed';
                        textArea.style.left = '-999999px';
                        textArea.style.top = '-999999px';
                        document.body.appendChild(textArea);
                        textArea.focus();
                        textArea.select();
                        const result = document.execCommand('copy');
                        document.body.removeChild(textArea);
                        return result;
                    }
                } catch (err) {
                    console.error('[PromptTagsDB] 复制到剪贴板失败:', err);
                    return false;
                }
            };
            
            // 显示 Toast 提示
            nodeType.prototype.showToast = function(message) {
                // 清除之前的定时器
                if (this.toastTimer) {
                    clearTimeout(this.toastTimer);
                    this.toastTimer = null;
                }
                
                this.toastMessage = message;
                this.toastOpacity = 1;
                
                // 2秒后开始淡出
                this.toastTimer = setTimeout(() => {
                    const fadeOut = () => {
                        this.toastOpacity -= 0.05;
                        if (this.toastOpacity > 0) {
                            if (app.graph) {
                                app.graph.setDirtyCanvas(true, true);
                            }
                            setTimeout(fadeOut, 30); // 每30ms减少一点透明度
                        } else {
                            this.toastOpacity = 0;
                            this.toastMessage = "";
                            if (app.graph) {
                                app.graph.setDirtyCanvas(true, true);
                            }
                        }
                    };
                    fadeOut();
                }, 2000);
                
                // 立即重绘显示 Toast
                if (app.graph) {
                    app.graph.setDirtyCanvas(true, true);
                }
            };
            
            // 处理点击
            const onMouseDown = nodeType.prototype.onMouseDown;
            nodeType.prototype.onMouseDown = function(e, localPos, canvas) {
                if (onMouseDown) {
                    const r = onMouseDown.apply(this, arguments);
                    if (r) return r;
                }
                
                const navY = 105;
                const navHeight = 50;
                const scrollAreaY = 155; // navY(105) + navHeight(50)
                const selectedAreaHeight = 70; // 已选标签区域高度
                const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5; // 减去已选区域
                const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5; // 已选标签区域起始位置
                
                // ⭐ 优先检查已选标签区域的点击(防止穿透)
                // 如果点击在已选标签区域内,先处理该区域的交互,如果处理了就直接返回
                if (localPos[1] >= selectedAreaY_local && localPos[1] <= selectedAreaY_local + selectedAreaHeight) {
                    // 检查是否点击了已选标签按钮(点击取消选择)
                    if (this.selectedTagButtons && this.selectedTagButtons.length > 0) {
                        for (let selectedBtn of this.selectedTagButtons) {
                            if (selectedBtn.rect) {
                                const { x, y, width, height } = selectedBtn.rect;
                                if (localPos[0] >= x && localPos[0] <= x + width &&
                                    localPos[1] >= y && localPos[1] <= y + height) {
                                    
                                    // 点击已选标签,移除选中状态
                                    this.selectedTagsSet.delete(selectedBtn.value);
                                    this.selectedTagsMap.delete(selectedBtn.value); // 同时删除 label 映射
                                    
                                    // 更新 selectedWidget - 使用新格式
                                    const selectedWidget = this.widgets.find(w => w.name === "selected");
                                    if (selectedWidget) {
                                        const savedValues = Array.from(this.selectedTagsSet).map(value => {
                                            const label = this.selectedTagsMap.get(value) || value;
                                            return `${label}::${value}`;
                                        });
                                        selectedWidget.value = savedValues.join(",");
                                    }
                                    
                                    // 重新计算已选标签区域高度
                                    this.calculateSelectedContentHeight();
                                    
                                    // 强制重绘
                                    canvas.setDirty(true);
                                    if (app.graph) {
                                        app.graph.setDirtyCanvas(true, true);
                                    }
                                    
                                    return true; // 阻止事件继续传播
                                }
                            }
                        }
                    }
                    
                    // 即使没有点击到已选标签按钮,只要在已选区域内,也要阻止事件穿透到下层
                    // 除非是点击滚动条
                    if (this.maxSelectedScrollY > 0) {
                        const selectedScrollBarWidth = 6;
                        const selectedScrollBarHeight = ((selectedAreaHeight - 18) / this.selectedContentHeight) * (selectedAreaHeight - 18);
                        const selectedScrollBarY = selectedAreaY_local + 18 + (this.selectedScrollY / this.maxSelectedScrollY) * (selectedAreaHeight - 18 - selectedScrollBarHeight);
                        const selectedScrollBarX = this.size[0] - selectedScrollBarWidth - 2;
                        
                        if (localPos[0] >= selectedScrollBarX && localPos[0] <= selectedScrollBarX + selectedScrollBarWidth &&
                            localPos[1] >= selectedScrollBarY && localPos[1] <= selectedScrollBarY + selectedScrollBarHeight) {
                            // 点击了滚动条,允许拖拽
                            this.isDraggingSelectedScrollbar = true;
                            this.dragStartY = localPos[1];
                            this.dragStartSelectedScrollY = this.selectedScrollY;
                            return true;
                        }
                    }
                    
                    // 点击在已选区域内但不是按钮或滚动条,仍然阻止穿透
                    return true;
                }
                
                // 检查是否点击了导航滚动条
                if (this.maxNavScrollY > 0) {
                    const navScrollBarWidth = 6;
                    const navScrollBarHeight = (navHeight / this.navContentHeight) * navHeight;
                    const navScrollBarY = navY + (this.navScrollY / this.maxNavScrollY) * (navHeight - navScrollBarHeight);
                    const navScrollBarX = this.size[0] - navScrollBarWidth - 2;
                    
                    if (localPos[0] >= navScrollBarX && localPos[0] <= navScrollBarX + navScrollBarWidth &&
                        localPos[1] >= navScrollBarY && localPos[1] <= navScrollBarY + navScrollBarHeight) {
                        this.isDraggingNavScrollbar = true;
                        this.dragStartY = localPos[1];
                        this.dragStartNavScrollY = this.navScrollY;
                        return true;
                    }
                }
                
                // 检查是否点击了标签滚动条
                if (this.maxScrollY > 0) {
                    const scrollBarWidth = 6;
                    const scrollBarHeight = (scrollAreaHeight / this.contentHeight) * scrollAreaHeight;
                    const scrollBarY = scrollAreaY + (this.scrollY / this.maxScrollY) * (scrollAreaHeight - scrollBarHeight);
                    const scrollBarX = this.size[0] - scrollBarWidth - 2;
                    
                    if (localPos[0] >= scrollBarX && localPos[0] <= scrollBarX + scrollBarWidth &&
                        localPos[1] >= scrollBarY && localPos[1] <= scrollBarY + scrollBarHeight) {
                        this.isDraggingScrollbar = true;
                        this.dragStartY = localPos[1];
                        this.dragStartScrollY = this.scrollY;
                        return true;
                    }
                }
                
                // 检查是否点击了导航按钮
                if (this.navButtons) {
                    for (let navBtn of this.navButtons) {
                        if (navBtn && navBtn.rect) {
                            const { x, y, width, height } = navBtn.rect;
                            if (localPos[0] >= x && localPos[0] <= x + width &&
                                localPos[1] >= y && localPos[1] <= y + height) {
                                
                                // 设置当前选中的二级分类
                                this.currentSubcategory = navBtn.subcategory;
                                
                                // 滚动到对应的分类位置
                                this.scrollToSubcategory(navBtn.subcategory);
                                canvas.setDirty(true);
                                return true;
                            }
                        }
                    }
                }
                
                // 检查是否点击了标签按钮
                if (this.tagButtons) {
                    for (let btn of this.tagButtons) {
                        // 跳过分类标题
                        if (btn.type === 'subcategory') continue;
                        
                        if (btn.rect) {
                            const { x, y, width, height } = btn.rect;
                            
                            // ⭐ 重要: 如果按钮在已选标签区域内或之下,跳过该按钮(避免穿透)
                            // 检查按钮的 Y 位置是否与已选区域重叠
                            if (y + height > selectedAreaY_local - 10) { // 留 10px 容错
                                continue; // 跳过可能被已选区域遮挡的按钮
                            }
                            
                            if (localPos[0] >= x && localPos[0] <= x + width &&
                                localPos[1] >= y && localPos[1] <= y + height) {
                                
                                // 检测双击
                                const currentTime = Date.now();
                                const isDoubleClick = 
                                    this.lastClickedButton === btn && 
                                    (currentTime - this.lastClickTime) < this.doubleClickDelay;
                                
                                if (isDoubleClick) {
                                    // 双击：取消延迟执行的单击操作
                                    if (this.singleClickTimer) {
                                        clearTimeout(this.singleClickTimer);
                                        this.singleClickTimer = null;
                                    }
                                    
                                    // 复制标签文本到剪贴板，不改变选中状态
                                    console.log('[PromptTagsDB] 双击标签:', btn.label);
                                    this.copyToClipboard(btn.label).then(success => {
                                        if (success) {
                                            this.showToast('已复制: ' + btn.label);
                                        } else {
                                            this.showToast('复制失败');
                                        }
                                    });
                                    
                                    // 重置双击检测
                                    this.lastClickTime = 0;
                                    this.lastClickedButton = null;
                                    
                                    // 强制重绘后直接返回
                                    canvas.setDirty(true);
                                    return true;
                                }
                                
                                // 单击：延迟执行选中逻辑（等待确认不是双击）
                                // 取消之前的延迟执行
                                if (this.singleClickTimer) {
                                    clearTimeout(this.singleClickTimer);
                                    this.singleClickTimer = null;
                                }
                                
                                // 记录点击信息用于双击检测
                                this.lastClickTime = currentTime;
                                this.lastClickedButton = btn;
                                
                                // 延迟执行单击逻辑
                                this.singleClickTimer = setTimeout(() => {
                                    // 切换选中状态
                                    if (this.selectedTagsSet.has(btn.value)) {
                                        this.selectedTagsSet.delete(btn.value);
                                        this.selectedTagsMap.delete(btn.value);
                                    } else {
                                        this.selectedTagsSet.add(btn.value);
                                        this.selectedTagsMap.set(btn.value, btn.label); // 同时保存 label
                                    }
                                    
                                    // 更新 selectedWidget - 使用新格式保存 label::value
                                    const selectedWidget = this.widgets.find(w => w.name === "selected");
                                    if (selectedWidget) {
                                        const savedValues = Array.from(this.selectedTagsSet).map(value => {
                                            const label = this.selectedTagsMap.get(value) || value;
                                            return `${label}::${value}`; // 保存为 "label::value" 格式
                                        });
                                        selectedWidget.value = savedValues.join(",");
                                    }
                                    
                                    // 重新计算已选标签区域高度
                                    this.calculateSelectedContentHeight();
                                    
                                    // 强制重绘
                                    if (app.graph) {
                                        app.graph.setDirtyCanvas(true, true);
                                    }
                                    
                                    this.singleClickTimer = null;
                                }, this.doubleClickDelay); // 等待 300ms
                                
                                // 强制重绘
                                canvas.setDirty(true);
                                return true;
                            }
                        }
                    }
                }
                
                return false;
            };
            
            // 处理鼠标移动（用于拖动滚动条）
            const onMouseMove = nodeType.prototype.onMouseMove;
            nodeType.prototype.onMouseMove = function(e, localPos, canvas) {
                // 已选标签滚动条拖动
                if (this.isDraggingSelectedScrollbar) {
                    const selectedAreaHeight = 70;
                    const scrollAreaY = 155;
                    const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5;
                    const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                    const selectedScrollBarHeight = ((selectedAreaHeight - 18) / this.selectedContentHeight) * (selectedAreaHeight - 18);
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = (selectedAreaHeight - 18) - selectedScrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxSelectedScrollY;
                    
                    this.selectedScrollY = Math.max(0, Math.min(this.dragStartSelectedScrollY + scrollDelta, this.maxSelectedScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                // 导航滚动条拖动
                if (this.isDraggingNavScrollbar) {
                    const navY = 75;
                    const navHeight = 50;
                    const navScrollBarHeight = (navHeight / this.navContentHeight) * navHeight;
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = navHeight - navScrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxNavScrollY;
                    
                    this.navScrollY = Math.max(0, Math.min(this.dragStartNavScrollY + scrollDelta, this.maxNavScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                // 标签滚动条拖动
                if (this.isDraggingScrollbar) {
                    const scrollAreaY = 125;
                    const scrollAreaHeight = this.size[1] - scrollAreaY; // 使用实际节点高度
                    const scrollBarHeight = (scrollAreaHeight / this.contentHeight) * scrollAreaHeight;
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = scrollAreaHeight - scrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxScrollY;
                    
                    this.scrollY = Math.max(0, Math.min(this.dragStartScrollY + scrollDelta, this.maxScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                if (onMouseMove) {
                    return onMouseMove.apply(this, arguments);
                }
                return false;
            };
            
            // 处理鼠标释放
            const onMouseUp = nodeType.prototype.onMouseUp;
            nodeType.prototype.onMouseUp = function(e, localPos, canvas) {
                if (this.isDraggingSelectedScrollbar) {
                    this.isDraggingSelectedScrollbar = false;
                    return true;
                }
                
                if (this.isDraggingNavScrollbar) {
                    this.isDraggingNavScrollbar = false;
                    return true;
                }
                
                if (this.isDraggingScrollbar) {
                    this.isDraggingScrollbar = false;
                    return true;
                }
                
                // 鼠标释放时检查是否需要重绘（可能刚完成调整大小）
                if (this._needsLayoutRecalc) {
                    //console.log('[PromptTagsDB] 鼠标释放，强制重绘');
                    this._needsLayoutRecalc = false;
                    
                    if (this.calculateContentHeight) {
                        this.calculateContentHeight();
                    }
                    if (this.calculateNavContentHeight) {
                        this.calculateNavContentHeight();
                    }
                    
                    if (app.graph) {
                        app.graph.setDirtyCanvas(true, true);
                    }
                    if (app.canvas) {
                        app.canvas.setDirty(true, true);
                        app.canvas.draw(true, true);
                    }
                }
                
                if (onMouseUp) {
                    return onMouseUp.apply(this, arguments);
                }
                return false;
            };
            
            // 处理鼠标移动（悬停效果 + 滚动条拖拽）
            nodeType.prototype.onMouseMove = function(e, localPos, canvas) {
                // 检查鼠标是否在节点范围内
                const isInsideNode = localPos[0] >= 0 && localPos[0] <= this.size[0] &&
                                    localPos[1] >= 0 && localPos[1] <= this.size[1];
                
                // 如果鼠标离开节点范围，停止拖拽
                if (!isInsideNode && (this.isDraggingScrollbar || this.isDraggingNavScrollbar || this.isDraggingSelectedScrollbar)) {
                    this.isDraggingScrollbar = false;
                    this.isDraggingNavScrollbar = false;
                    this.isDraggingSelectedScrollbar = false;
                    return false;
                }
                
                // 处理已选标签滚动条拖拽
                if (this.isDraggingSelectedScrollbar) {
                    const selectedAreaHeight = 70;
                    const scrollAreaY = 155;
                    const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5;
                    const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                    const selectedScrollBarHeight = ((selectedAreaHeight - 18) / this.selectedContentHeight) * (selectedAreaHeight - 18);
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = (selectedAreaHeight - 18) - selectedScrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxSelectedScrollY;
                    
                    this.selectedScrollY = Math.max(0, Math.min(this.dragStartSelectedScrollY + scrollDelta, this.maxSelectedScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                // 处理导航滚动条拖拽
                if (this.isDraggingNavScrollbar) {
                    const navY = 105;
                    const navHeight = 50;
                    const navScrollBarHeight = (navHeight / this.navContentHeight) * navHeight;
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = navHeight - navScrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxNavScrollY;
                    
                    this.navScrollY = Math.max(0, Math.min(this.dragStartNavScrollY + scrollDelta, this.maxNavScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                // 处理标签滚动条拖拽
                if (this.isDraggingScrollbar) {
                    const scrollAreaY = 155;
                    const scrollAreaHeight = this.size[1] - scrollAreaY;
                    const scrollBarHeight = (scrollAreaHeight / this.contentHeight) * scrollAreaHeight;
                    
                    const deltaY = localPos[1] - this.dragStartY;
                    const scrollRange = scrollAreaHeight - scrollBarHeight;
                    const scrollDelta = (deltaY / scrollRange) * this.maxScrollY;
                    
                    this.scrollY = Math.max(0, Math.min(this.dragStartScrollY + scrollDelta, this.maxScrollY));
                    canvas.setDirty(true);
                    return true;
                }
                
                // 悬停效果检测
                const navY = 105;
                const navHeight = 50;
                const scrollAreaY = 155;
                const selectedAreaHeight = 70;
                const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5;
                const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                
                let needsRedraw = false;
                let shouldShowPointer = false;
                
                // 检查已选标签滚动条悬停
                if (this.maxSelectedScrollY > 0) {
                    const selectedScrollBarWidth = 6;
                    const selectedScrollBarHeight = ((selectedAreaHeight - 18) / this.selectedContentHeight) * (selectedAreaHeight - 18);
                    const selectedScrollBarY = selectedAreaY_local + 18 + (this.selectedScrollY / this.maxSelectedScrollY) * (selectedAreaHeight - 18 - selectedScrollBarHeight);
                    const selectedScrollBarX = this.size[0] - selectedScrollBarWidth - 2;
                    
                    const wasHovered = this.hoveredSelectedScrollbar;
                    this.hoveredSelectedScrollbar = localPos[0] >= selectedScrollBarX && 
                                                     localPos[0] <= selectedScrollBarX + selectedScrollBarWidth &&
                                                     localPos[1] >= selectedScrollBarY && 
                                                     localPos[1] <= selectedScrollBarY + selectedScrollBarHeight;
                    
                    if (wasHovered !== this.hoveredSelectedScrollbar) needsRedraw = true;
                    if (this.hoveredSelectedScrollbar) shouldShowPointer = true;
                }
                
                // 检查导航滚动条悬停
                if (this.maxNavScrollY > 0) {
                    const navScrollBarWidth = 6;
                    const navScrollBarHeight = (navHeight / this.navContentHeight) * navHeight;
                    const navScrollBarY = navY + (this.navScrollY / this.maxNavScrollY) * (navHeight - navScrollBarHeight);
                    const navScrollBarX = this.size[0] - navScrollBarWidth - 2;
                    
                    const wasHovered = this.hoveredNavScrollbar;
                    this.hoveredNavScrollbar = localPos[0] >= navScrollBarX && 
                                              localPos[0] <= navScrollBarX + navScrollBarWidth &&
                                              localPos[1] >= navScrollBarY && 
                                              localPos[1] <= navScrollBarY + navScrollBarHeight;
                    
                    if (wasHovered !== this.hoveredNavScrollbar) needsRedraw = true;
                    if (this.hoveredNavScrollbar) shouldShowPointer = true;
                }
                
                // 检查标签滚动条悬停
                if (this.maxScrollY > 0) {
                    const scrollBarWidth = 6;
                    const scrollBarHeight = (scrollAreaHeight / this.contentHeight) * scrollAreaHeight;
                    const scrollBarY = scrollAreaY + (this.scrollY / this.maxScrollY) * (scrollAreaHeight - scrollBarHeight);
                    const scrollBarX = this.size[0] - scrollBarWidth - 2;
                    
                    const wasHovered = this.hoveredScrollbar;
                    this.hoveredScrollbar = localPos[0] >= scrollBarX && 
                                           localPos[0] <= scrollBarX + scrollBarWidth &&
                                           localPos[1] >= scrollBarY && 
                                           localPos[1] <= scrollBarY + scrollBarHeight;
                    
                    if (wasHovered !== this.hoveredScrollbar) needsRedraw = true;
                    if (this.hoveredScrollbar) shouldShowPointer = true;
                }
                
                // 检查导航按钮悬停
                let hoveredNav = null;
                if (this.navButtons) {
                    for (let navBtn of this.navButtons) {
                        if (navBtn && navBtn.rect) {
                            const { x, y, width, height } = navBtn.rect;
                            if (localPos[0] >= x && localPos[0] <= x + width &&
                                localPos[1] >= y && localPos[1] <= y + height) {
                                hoveredNav = navBtn;
                                shouldShowPointer = true;
                                break;
                            }
                        }
                    }
                }
                if (this.hoveredNavButton !== hoveredNav) {
                    this.hoveredNavButton = hoveredNav;
                    needsRedraw = true;
                }
                
                // 检查标签按钮悬停
                let hoveredTag = null;
                if (this.tagButtons) {
                    for (let btn of this.tagButtons) {
                        if (btn.type === 'tag' && btn.rect) {
                            const { x, y, width, height } = btn.rect;
                            if (localPos[0] >= x && localPos[0] <= x + width &&
                                localPos[1] >= y && localPos[1] <= y + height) {
                                hoveredTag = btn;
                                shouldShowPointer = true;
                                break;
                            }
                        }
                    }
                }
                if (this.hoveredTagButton !== hoveredTag) {
                    this.hoveredTagButton = hoveredTag;
                    needsRedraw = true;
                }
                
                // 检查已选标签按钮悬停
                let hoveredSelectedTag = null;
                if (this.selectedTagButtons) {
                    for (let btn of this.selectedTagButtons) {
                        if (btn.rect) {
                            const { x, y, width, height } = btn.rect;
                            if (localPos[0] >= x && localPos[0] <= x + width &&
                                localPos[1] >= y && localPos[1] <= y + height) {
                                hoveredSelectedTag = btn;
                                shouldShowPointer = true;
                                break;
                            }
                        }
                    }
                }
                if (this.hoveredSelectedTag !== hoveredSelectedTag) {
                    this.hoveredSelectedTag = hoveredSelectedTag;
                    needsRedraw = true;
                }
                
                // 设置鼠标样式
                this._shouldShowPointer = shouldShowPointer;
                if (shouldShowPointer) {
                    document.body.classList.add('tag-selector-pointer-active');
                } else {
                    document.body.classList.remove('tag-selector-pointer-active');
                }
                
                // 需要重绘时触发
                if (needsRedraw) {
                    canvas.setDirty(true);
                }
                
                return false;
            };
            
            // 处理鼠标离开节点（清除悬停状态和拖拽状态）
            const onMouseLeave = nodeType.prototype.onMouseLeave;
            nodeType.prototype.onMouseLeave = function(e, canvas) {
                // 清除所有悬停状态
                const hadHover = this.hoveredNavButton || this.hoveredTagButton || this.hoveredScrollbar || this.hoveredNavScrollbar || this.hoveredSelectedScrollbar || this.hoveredSelectedTag;
                
                this.hoveredNavButton = null;
                this.hoveredTagButton = null;
                this.hoveredScrollbar = false;
                this.hoveredNavScrollbar = false;
                this.hoveredSelectedScrollbar = false;
                this.hoveredSelectedTag = null;
                
                // ⭐ 重要：清除拖拽状态，防止鼠标离开后继续拖拽滚动条
                this.isDraggingScrollbar = false;
                this.isDraggingNavScrollbar = false;
                this.isDraggingSelectedScrollbar = false;
                
                // 恢复鼠标样式 - 移除 CSS 类名
                document.body.classList.remove('tag-selector-pointer-active');
                
                // 如果有悬停状态，需要重绘
                if (hadHover && canvas) {
                    canvas.setDirty(true);
                }
                
                if (onMouseLeave) {
                    return onMouseLeave.apply(this, arguments);
                }
                
                return false;
            };
            
            // 处理滚轮事件
            nodeType.prototype.onMouseWheel = function(e, localPos, canvas) {
                const navY = 105;
                const navHeight = 50;
                const scrollAreaY = 155; // navY(105) + navHeight(50) + 调整(10)
                const selectedAreaHeight = 70;
                const scrollAreaHeight = this.size[1] - scrollAreaY - selectedAreaHeight - 5; // 减去已选区域
                const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                
                // 检查是否在已选标签区域内
                if (localPos[1] >= selectedAreaY_local && localPos[1] <= selectedAreaY_local + selectedAreaHeight) {
                    if (this.maxSelectedScrollY > 0) {
                        // 滚动速度
                        const scrollAmount = e.deltaY || e.detail || (e.wheelDelta ? -e.wheelDelta : 0);
                        const scrollSpeed = 30;
                        
                        this.selectedScrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                        this.selectedScrollY = Math.max(0, Math.min(this.selectedScrollY, this.maxSelectedScrollY));
                        
                        canvas.setDirty(true);
                        
                        // 阻止事件冒泡到 ComfyUI 画布
                        e.preventDefault && e.preventDefault();
                        e.stopPropagation && e.stopPropagation();
                        return true;
                    }
                }
                
                // 检查是否在滚动区域内
                if (localPos[1] >= scrollAreaY && localPos[1] <= scrollAreaY + scrollAreaHeight) {
                    if (this.maxScrollY > 0) {
                        // 滚动速度
                        const scrollAmount = e.deltaY || e.detail || (e.wheelDelta ? -e.wheelDelta : 0);
                        const scrollSpeed = 30;
                        
                        this.scrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                        this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScrollY));
                        
                        canvas.setDirty(true);
                        
                        // 阻止事件冒泡到 ComfyUI 画布
                        e.preventDefault && e.preventDefault();
                        e.stopPropagation && e.stopPropagation();
                        return true;
                    }
                }
                
                // 不要调用原始的 onMouseWheel，直接返回 false
                return false;
            };
            
            // 滚动到指定分类
            nodeType.prototype.scrollToSubcategory = function(subcategory) {
                // 查找分类标题的位置
                for (let btn of this.tagButtons) {
                    if (btn.type === 'subcategory' && btn.label === subcategory) {
                        if (btn.contentYPosition !== undefined) {
                            // 直接使用内容位置作为目标滚动值
                            const targetScrollY = btn.contentYPosition - 10; // 稍微向上偏移一点
                            this.scrollY = Math.max(0, Math.min(targetScrollY, this.maxScrollY));
                            break;
                        }
                    }
                }
            };
        }
    }
});

// 在扩展注册后，监听 app 初始化完成
app.registerExtension({
    name: "PromptTagsDB.TagSelector.WheelInterceptor",
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        // 这个钩子会在节点定义前调用，但我们需要在 canvas 初始化后
    },
    async nodeCreated(node) {
        // 每次节点创建时都尝试设置拦截器（只会设置一次）
        if (!window._tagSelectorWheelInterceptorInstalled) {
            setupGlobalWheelInterceptor();
        }
    }
});

// 全局滚轮拦截器设置函数
function setupGlobalWheelInterceptor() {
    // 等待 app.canvas 初始化
    const checkAndSetup = () => {
        if (!app.canvas || !app.canvas.canvas) {
            //console.log('[PromptTagsDB] 等待画布初始化...');
            setTimeout(checkAndSetup, 200);
            return;
        }
        
        if (window._tagSelectorWheelInterceptorInstalled) {
            return; // 已经安装过了
        }
        
        //console.log('[PromptTagsDB] 准备覆盖画布滚轮事件');
        
        // 获取画布的构造函数
        const LGraphCanvas = app.canvas.constructor;
        
        // 保存原始的滚轮处理方法（从原型获取）
        const originalProcessMouseWheel = LGraphCanvas.prototype.processMouseWheel;
        
        // 覆盖原型上的方法
        LGraphCanvas.prototype.processMouseWheel = function(e) {
            // 获取鼠标位置
            const rect = this.canvas.getBoundingClientRect();
            const canvasX = e.clientX - rect.left;
            const canvasY = e.clientY - rect.top;
            
            // 转换为画布坐标
            const graphX = canvasX / this.ds.scale - this.ds.offset[0];
            const graphY = canvasY / this.ds.scale - this.ds.offset[1];
            
            // console.log('[Wheel] tagSelectorNodes.size:', tagSelectorNodes.size);
            
            // 检查所有标签选择器节点
            if (tagSelectorNodes.size > 0) {
                for (const node of tagSelectorNodes) {
                    if (!node.pos || !node.size) continue;
                    
                    const localX = graphX - node.pos[0];
                    const localY = graphY - node.pos[1];
                    
                    // console.log('[Wheel] 检查节点 - localX:', localX.toFixed(2), 'localY:', localY.toFixed(2), 'nodeSize:', node.size[0].toFixed(2), 'x', node.size[1].toFixed(2));
                    
                    // 检查鼠标是否在节点内
                    if (localX < 0 || localX > node.size[0] || localY < 0 || localY > node.size[1]) {
                        // console.log('[Wheel] 不在节点内，跳过');
                        continue; // 不在节点内，跳过
                    }
                    
                    // console.log('[Wheel] 在节点内！');
                    
                    const navY = 105;
                    const navHeight = 50;
                    const scrollAreaY = 155; // navY(105) + navHeight(50)
                    const selectedAreaHeight = 70;
                    const scrollAreaHeight = node.size[1] - scrollAreaY - selectedAreaHeight - 5; // 减去已选区域
                    const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                    
                    // 检查鼠标是否在已选标签区域内
                    if (localY >= selectedAreaY_local && localY <= selectedAreaY_local + selectedAreaHeight) {
                        if (node.maxSelectedScrollY > 0) {
                            // 执行已选标签滚动
                            const scrollAmount = e.deltaY || e.detail || (e.wheelDelta ? -e.wheelDelta : 0);
                            const scrollSpeed = 30;
                            
                            node.selectedScrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.selectedScrollY = Math.max(0, Math.min(node.selectedScrollY, node.maxSelectedScrollY));
                            
                            // 重绘
                            this.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            
                            return; // 不调用原始方法
                        }
                    }
                    
                    // 检查鼠标是否在导航区域内
                    if (localY >= navY && localY <= navY + navHeight) {
                        if (node.maxNavScrollY > 0) {
                            // 执行导航滚动
                            const scrollAmount = e.deltaY || e.detail || (e.wheelDelta ? -e.wheelDelta : 0);
                            const scrollSpeed = 30;
                            
                            node.navScrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.navScrollY = Math.max(0, Math.min(node.navScrollY, node.maxNavScrollY));
                            
                            // 重绘
                            this.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            
                            return; // 不调用原始方法
                        }
                    }
                    
                    // 检查鼠标是否在标签滚动区域内
                    if (localY >= scrollAreaY && localY <= scrollAreaY + scrollAreaHeight) {
                        if (node.maxScrollY > 0) {
                            // 执行标签滚动
                            const scrollAmount = e.deltaY || e.detail || (e.wheelDelta ? -e.wheelDelta : 0);
                            const scrollSpeed = 30;
                            
                            node.scrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.scrollY = Math.max(0, Math.min(node.scrollY, node.maxScrollY));
                            
                            // 重绘
                            this.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            
                            return; // 不调用原始方法
                        }
                    }
                }
            }
            
            // 如果不在标签选择器区域，调用原始方法
            if (originalProcessMouseWheel) {
                return originalProcessMouseWheel.apply(this, arguments);
            }
        };
        
        window._tagSelectorWheelInterceptorInstalled = true;
        //console.log('[PromptTagsDB] 画布滚轮事件已覆盖');
        
        // 额外在 canvas DOM 元素上添加事件监听器
        const canvasElement = app.canvas.canvas;
        if (canvasElement) {
            canvasElement.addEventListener('wheel', function(e) {
                // 获取鼠标位置
                const rect = canvasElement.getBoundingClientRect();
                const canvasX = e.clientX - rect.left;
                const canvasY = e.clientY - rect.top;
                
                // 转换为画布坐标
                const graphX = canvasX / app.canvas.ds.scale - app.canvas.ds.offset[0];
                const graphY = canvasY / app.canvas.ds.scale - app.canvas.ds.offset[1];
                
                // 检查所有标签选择器节点
                for (const node of tagSelectorNodes) {
                    if (!node.pos || !node.size) continue;
                    
                    const localX = graphX - node.pos[0];
                    const localY = graphY - node.pos[1];
                    
                    const navY = 105;
                    const navHeight = 50;
                    const scrollAreaY = 155; // navY(105) + navHeight(50)
                    const selectedAreaHeight = 70;
                    const scrollAreaHeight = node.size[1] - scrollAreaY - selectedAreaHeight - 5; // 减去已选区域
                    const selectedAreaY_local = scrollAreaY + scrollAreaHeight + 5;
                    
                    // 检查鼠标是否在已选标签区域内
                    if (localX >= 0 && localX <= node.size[0] &&
                        localY >= selectedAreaY_local && localY <= selectedAreaY_local + selectedAreaHeight) {
                        
                        if (node.maxSelectedScrollY > 0) {
                            // 执行已选标签滚动
                            const scrollAmount = e.deltaY;
                            const scrollSpeed = 30;
                            
                            node.selectedScrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.selectedScrollY = Math.max(0, Math.min(node.selectedScrollY, node.maxSelectedScrollY));
                            
                            // 重绘
                            app.canvas.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            e.stopImmediatePropagation();
                            
                            return false;
                        }
                    }
                    
                    // 检查鼠标是否在导航区域内
                    if (localX >= 0 && localX <= node.size[0] &&
                        localY >= navY && localY <= navY + navHeight) {
                        
                        if (node.maxNavScrollY > 0) {
                            // 执行导航滚动
                            const scrollAmount = e.deltaY;
                            const scrollSpeed = 30;
                            
                            node.navScrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.navScrollY = Math.max(0, Math.min(node.navScrollY, node.maxNavScrollY));
                            
                            // 重绘
                            app.canvas.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            e.stopImmediatePropagation();
                            
                            return false;
                        }
                    }
                    
                    // 检查鼠标是否在标签滚动区域内
                    if (localX >= 0 && localX <= node.size[0] &&
                        localY >= scrollAreaY && localY <= scrollAreaY + scrollAreaHeight) {
                        
                        if (node.maxScrollY > 0) {
                            // 执行标签滚动
                            const scrollAmount = e.deltaY;
                            const scrollSpeed = 30;
                            
                            node.scrollY += (scrollAmount > 0 ? scrollSpeed : -scrollSpeed);
                            node.scrollY = Math.max(0, Math.min(node.scrollY, node.maxScrollY));
                            
                            // 重绘
                            app.canvas.setDirty(true, true);
                            
                            // 阻止默认行为
                            e.preventDefault();
                            e.stopPropagation();
                            e.stopImmediatePropagation();
                            
                            return false;
                        }
                    }
                }
            }, { passive: false, capture: true });
        }
    };
    
    checkAndSetup();
}
