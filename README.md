# 小店打印台

手机优先的打印店报价、扫码上传、当日记账和日结页面。静态页面托管在 GitHub Pages；完成下方 Supabase 项目配置后，文件进入私有云端收件箱。收件箱只通过 Edge Function 和店主 PIN 访问。Supabase 尚未配置时，页面会禁用上传并明确提示。

## 在线地址

- 报价与日结：https://yujinjiang-fei.github.io/print-shop-ai/?v=20261230-auto-match-1
- 扫码文件页：https://yujinjiang-fei.github.io/print-shop-ai/?v=20261230-auto-match-1
- 演示视频：https://qu.ax/5lf4Y
- (以上链接若在此界面难以打开，请复制此链接与浏览器。)

二维码直达独立上传页。手机浏览器安全限制要求顾客先勾选文件授权说明，再点“从手机选择文件”打开系统文件选择器；网页不会未经选择访问手机文件或读取微信应用数据。支持 PDF、图片、Office、TXT 和 ZIP 文件，单个文件最大 30 MB。微信加密备份数据库不属于可直接打印的导出文件。

## 部署 Supabase 云端文件服务

仓库不包含项目密钥。新建 Supabase 项目后：

1. 在项目 **SQL Editor** 执行 [`supabase/schema.sql`](supabase/schema.sql)，创建私有文件桶、文件清单和限流表。
2. 在 [`cloud-config.js`](cloud-config.js) 填入 Supabase Project URL 和 **publishable/anon key**。这个浏览器公钥不是 service-role secret；不要把 service-role key 写入网页或 Git。
3. 安装 Supabase CLI 并登录、关联项目。可在 Supabase Dashboard 的 Edge Function Secrets 设置店主 PIN 和两条独立随机字符串 `RATE_LIMIT_PEPPER`、`CRON_SECRET`（不要提交或分享它们），然后部署函数：

   ```powershell
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy print-shop-files --no-verify-jwt
   ```

   Supabase Edge Function 使用平台提供的 `SUPABASE_URL` 与 `SUPABASE_SERVICE_ROLE_KEY` 环境变量；service-role key 不应公开。上传免登录；店主 PIN 只用于查看文件名和删除文件，网页不提供文件预览或下载。更新函数源码后需重新部署 Edge Function；浏览器直传遇到网络错误时，页面会尝试通过此函数中转文件。
4. 在 Supabase SQL Editor 创建 Vault secrets（使用真实 Project URL，并与函数 secret 中的 CRON_SECRET 一致），再执行 [`supabase/cron.sql`](supabase/cron.sql)：

   ```sql
   select vault.create_secret(
     'https://YOUR_PROJECT_REF.supabase.co/functions/v1/print-shop-files',
     'print_shop_cleanup_url'
   );
   select vault.create_secret('YOUR_CRON_SECRET', 'print_shop_cleanup_secret');
   ```

   清理任务每 15 分钟运行一次，按中国时区移除前一天及更早的已完成文件；正常情况下午夜首轮清理。为避免尚未用完的签名上传链接在清理后重新生成旧文件，待上传记录会保留到签名链接过期（2 小时）后，再由下一轮清理；最迟约为跨日后 2 小时 20 分钟。请在 Supabase Cron/Function logs 检查任务运行状态。
5. 把配置提交到仓库并推送 `main`，GitHub Pages 会重新发布。扫码上传和收件箱功能只有在 Supabase SQL、函数、Secrets、Cron 和公开网页配置都完成后才会启用。

**隐私与保留期：**上传者需确认有权分享所选内容；聊天记录应先取得相关人员同意。文件保存在 Supabase 私有 bucket，由云端服务接收；任何访客不能列出或下载文件，店主 PIN 验证后只可查看文件名和删除文件，不可在线打开或下载内容。每个 IP 的上传限制为每小时 10 个文件，单文件上限 30 MB。文件只保留到次日清理；本地账单仍保存在当前浏览器，不会跨设备同步。不要上传不应交给打印店处理的敏感资料。

## 本地预览

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

打开 <http://127.0.0.1:4173/>。本地预览文件上传仍使用已配置的云端服务；`cloud-config.js` 为空时会明确显示“云端服务待配置”。

## 修改费率与估算

- 在 `pricing.js` 集中修改示例纸张、黑白/彩色和耗材费率。
- 纸张库存首次启用时每种纸张从 200 张开始；记入订单后按纸张和实际张数扣减，低于 50 张时提示补充。可在“纸张库存”中登记补货，库存保存在当前浏览器设备。
- 纸张已扩充 A4 厚纸/卡纸/铜版/相片/不干胶纸、A5、B5、B4、A3 等规格；费率仍须换成门店真实价格。
- 不再人工选择每份页数：PDF 读取 PDF 页数，图片按 1 页，PPT 按幻灯片数，Excel 按工作表数，Word 读取文档页数属性；无法准确推断时可在文字里说页数覆盖。不同 Office 文件的分页可能和实际打印设置不同，应以打印预览为准。
- 关键词提示仍是可解释的本地规则，不是 AI 模型。
