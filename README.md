# 小店打印台

手机优先的打印店报价、扫码上传、当日记账和日结页面。静态页面托管在 GitHub Pages；完成下方 Supabase 项目配置后，文件进入私有云端收件箱。收件箱只通过 Edge Function 和店主 PIN 访问。Supabase 尚未配置时，页面会禁用上传并明确提示。

## 在线地址

- 报价与日结：https://yujinjiang-fei.github.io/print-shop-ai/
- 扫码文件页：https://yujinjiang-fei.github.io/print-shop-ai/?upload=1

二维码直达独立上传页。手机浏览器安全限制要求顾客再点“从手机选择文件”才能打开系统文件选择器；网页不能在扫码后未经点击访问手机文件。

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

   Supabase Edge Function 使用平台提供的 `SUPABASE_URL` 与 `SUPABASE_SERVICE_ROLE_KEY` 环境变量；service-role key 不应公开。上传免登录，私有收件箱、下载、删除均要求店主 PIN。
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

**隐私与保留期：**文件保存在 Supabase 私有 bucket，由云端服务接收；任何访客不能列出或下载文件，只有配置 PIN 的店主可访问收件箱。每个 IP 的上传限制为每小时 10 个文件，单文件上限 30 MB。文件只保留到次日清理；本地账单仍保存在当前浏览器，不会跨设备同步。不要上传不应交给打印店处理的敏感资料。

## 本地预览

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

打开 <http://127.0.0.1:4173/>。本地预览文件上传仍使用已配置的云端服务；`cloud-config.js` 为空时会明确显示“云端服务待配置”。

## 修改费率与估算

- 在 `pricing.js` 集中修改示例纸张、黑白/彩色和耗材费率。
- 纸张已扩充 A4 厚纸/卡纸/铜版/相片/不干胶纸、A5、B5、B4、A3 等规格；费率仍须换成门店真实价格。
- 不再人工选择每份页数：PDF 读取 PDF 页数，图片按 1 页，PPT 按幻灯片数，Excel 按工作表数，Word 读取文档页数属性；无法准确推断时可在文字里说页数覆盖。不同 Office 文件的分页可能和实际打印设置不同，应以打印预览为准。
- 关键词提示仍是可解释的本地规则，不是 AI 模型。
## 项目介绍


**小店打印台**是一款面向打印店日常接单的手机优先网页原型，帮助店员快速估价、记录订单、查看每日营业情况，并让顾客通过扫码上传待打印文件。报价费率集中配置，文件通过 Supabase 私有云端收件箱管理，账单与日结保存在店员设备的浏览器中。


## 核心功能


- 按打印内容提供可解释的关键词建议，并根据纸张、颜色、单双面、份数和耗材即时计算价格。
- 支持多种 A4/A5/B5/B4/A3 纸张及常见 PDF、图片、Office 文件上传；可从扫描二维码进入独立上传页。
- 店主通过 PIN 查看、下载或删除当日收件箱文件；旧文件按中国时区定期清理。
- 订单加入当日账单后汇总销售额、订单数、打印量和耗材用量，支持日结和历史日期查看。
- 提供打印确认提示。**当前“打印”按钮只显示“打印成功，请到打印机前等待取件！”提示，并未连接实体打印机或发送打印任务。**


## 运行方法


在项目根目录运行：


```powershell
python -m http.server 4173 --bind 127.0.0.1
```


然后打开 `http://127.0.0.1:4173/`。扫码上传依赖已配置的 Supabase；本地账单保存在当前浏览器设备，不会自动跨设备同步。线上地址：[小店打印台](https://yujinjiang-fei.github.io/print-shop-ai/)。


## 技术亮点


- 使用原生 HTML、CSS、JavaScript 构建轻量响应式前端，无需前端依赖安装。
- 采用规则式关键词提示和文件元数据启发式页数估算，并在界面说明估算限制。
- 文件放入 Supabase 私有 Storage；Edge Function 负责签名上传、PIN 保护的收件箱操作、限流和清理。
- GitHub Pages 托管静态网页；Supabase Cron/Vault 配合按中国时区清理过期文件。
- 费率配置集中于 `pricing.js`，方便按门店实际价格调整。
