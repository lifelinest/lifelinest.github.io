/**
 * AnZhiYu - console heatmap data
 * 构建期把全站文章聚合成前端可直接消费的 JSON，随控制台一起输出。
 * 纯静态：无后端、无额外请求。
 */
"use strict";

hexo.extend.helper.register("console_heatmap_data", function () {
  const site = this.site;
  if (!site || !site.posts || !site.posts.length) return "[]";

  const toNames = (q) =>
    q && typeof q.toArray === "function" ? q.toArray().map((x) => x.name) : [];

  const list = [];
  site.posts.forEach((post) => {
    const date = post.date.clone();
    if (this.config.timezone) date.tz(this.config.timezone);
    list.push({
      ym: date.format("YYYY-MM"),
      title: String(post.title || ""),
      url: this.url_for(post.path),
      tags: toNames(post.tags),
      cats: toNames(post.categories),
    });
  });

  // 防止标题里的 < 把内联 script 提前闭合
  return JSON.stringify(list).replace(/</g, "\\u003c");
});
