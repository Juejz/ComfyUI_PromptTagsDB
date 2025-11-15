import { app } from "../../scripts/app.js";

app.registerExtension({
    name: "PromptTagsDB.TextPreview",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name === "PromptTextPreviewNode") {
            const onNodeCreated = nodeType.prototype.onNodeCreated;
            
            nodeType.prototype.onNodeCreated = function() {
                const ret = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
                
                // 保存预览文本
                this.previewText = "";
                
                // 获取输入文本
                this.getInputText = function() {
                    if (this.inputs && this.inputs.length > 0) {
                        const input = this.inputs[0];
                        if (input.link != null) {
                            const link = app.graph.links[input.link];
                            if (link) {
                                const originNode = app.graph.getNodeById(link.origin_id);
                                if (originNode && originNode.widgets) {
                                    const selectedWidget = originNode.widgets.find(w => w.name === "selected");
                                    if (selectedWidget && selectedWidget.value) {
                                        const separatorWidget = originNode.widgets.find(w => w.name === "separator");
                                        const separator = separatorWidget ? separatorWidget.value : ", ";
                                        
                                        // 检查连接的是哪个输出端口
                                        // link.origin_slot: 0=output_text(英文), 1=labels_text(中文)
                                        const outputSlot = link.origin_slot || 0;
                                        
                                        // 解析 selectedWidget.value，支持两种格式：
                                        // 1. 新格式: "label1::value1,label2::value2"
                                        // 2. 旧格式: "value1,value2"
                                        const items = selectedWidget.value.split(",").map(item => item.trim()).filter(item => item);
                                        
                                        if (outputSlot === 1) {
                                            // labels_text 输出：返回中文 label
                                            const labels = items.map(item => {
                                                if (item.includes('::')) {
                                                    const parts = item.split('::', 2);
                                                    return parts.length === 2 ? parts[0] : item;  // 取 label
                                                } else {
                                                    return item;  // 旧格式
                                                }
                                            });
                                            return labels.join(separator);
                                        } else {
                                            // output_text 输出：返回英文 value
                                            const values = items.map(item => {
                                                if (item.includes('::')) {
                                                    const parts = item.split('::', 2);
                                                    return parts.length === 2 ? parts[1] : item;  // 取 value
                                                } else {
                                                    return item;  // 旧格式
                                                }
                                            });
                                            return values.join(separator);
                                        }
                                    }
                                }
                            }
                        }
                    }
                    return "";
                };
                
                // 定期更新
                this.updateTimer = setInterval(() => {
                    this.previewText = this.getInputText();
                }, 200);
                
                return ret;
            };
            
            // 在节点上绘制文本
            const onDrawForeground = nodeType.prototype.onDrawForeground;
            nodeType.prototype.onDrawForeground = function(ctx) {
                if (onDrawForeground) {
                    onDrawForeground.apply(this, arguments);
                }
                
                const text = this.previewText || "等待输入...";
                
                // 设置文本样式
                ctx.save();
                ctx.fillStyle = text ? "#e0e0e0" : "#888";
                ctx.font = "14px Consolas, Monaco, monospace";
                ctx.textAlign = "left";
                ctx.textBaseline = "top";
                
                // 绘制背景框
                const padding = 10;
                const lineHeight = 20;
                const maxWidth = this.size[0] - padding * 2;
                
                // 文本换行处理
                const lines = [];
                const words = text.split(" ");
                let currentLine = "";
                
                for (let word of words) {
                    const testLine = currentLine ? currentLine + " " + word : word;
                    const metrics = ctx.measureText(testLine);
                    if (metrics.width > maxWidth && currentLine) {
                        lines.push(currentLine);
                        currentLine = word;
                    } else {
                        currentLine = testLine;
                    }
                }
                if (currentLine) lines.push(currentLine);
                
                // 绘制背景
                const bgHeight = Math.min(lines.length * lineHeight + padding * 2, 150);
                ctx.fillStyle = "rgba(42, 42, 42, 0.95)";
                ctx.fillRect(padding, 35, this.size[0] - padding * 2, bgHeight);
                
                // 绘制边框
                ctx.strokeStyle = "#3a3a3a";
                ctx.lineWidth = 1;
                ctx.strokeRect(padding, 35, this.size[0] - padding * 2, bgHeight);
                
                // 绘制文本
                ctx.fillStyle = text ? "#e0e0e0" : "#888";
                const maxLines = Math.floor(130 / lineHeight);
                for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
                    ctx.fillText(lines[i], padding + 5, 40 + i * lineHeight);
                }
                
                ctx.restore();
            };
            
            // 清理
            const onRemoved = nodeType.prototype.onRemoved;
            nodeType.prototype.onRemoved = function() {
                if (this.updateTimer) {
                    clearInterval(this.updateTimer);
                    this.updateTimer = null;
                }
                if (onRemoved) {
                    onRemoved.apply(this, arguments);
                }
            };
        }
    }
});
