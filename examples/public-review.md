# 公网评委试用与正式环境

同一份 TeamProof 代码可分别运行独立的模拟试单、沙箱订单和正式收款。HTTPS 入口使用 `TEAMPROOF_PUBLIC_ORIGIN`，后端监听本机 `127.0.0.1`，公网由隧道或同机反向代理接入。

## 手边有 Mac 或 Windows 时，先开模拟试用

1. 在一台可持续开机的测试设备检出本 PR，准备 Node.js 22+、桌面 Edge 和 cloudflared。试用目录使用独立数据，放虚构项目。
2. 第一个终端打开隧道。复制输出的 `https://…trycloudflare.com` 地址，保持进程运行。

   ```sh
   cloudflared tunnel --url http://127.0.0.1:3000
   ```

3. 第二个终端代入实际地址，启动模拟试用实例。

   macOS

   ```sh
   TEAMPROOF_REVIEW_DEMO=1 TEAMPROOF_PUBLIC_ORIGIN=https://YOUR-HOST.trycloudflare.com npm start
   ```

   Windows PowerShell

   ```powershell
   $env:TEAMPROOF_REVIEW_DEMO = '1'
   $env:TEAMPROOF_PUBLIC_ORIGIN = 'https://YOUR-HOST.trycloudflare.com'
   npm start
   ```

4. 用第二台设备的无痕浏览器打开同一个地址，点击「用三人示例试跑」。重号修复后模拟解锁，给另一浏览器发成员链接，确认后下载交付。记录实际网址及试用结果。几何预检和出图需在宿主安装桌面 Edge。

Quick Tunnel 的地址随重启变化，进程关闭后失效。它适合限时试用和异机验收。正式评审入口应在整个评审期保持可用。[Cloudflare Quick Tunnels 官方说明](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## 正式评审与收款环境

如果团队没有可长期开机的设备，优先申请一台 Windows 云主机，保留已有 Edge 出图链路。设置磁盘持久化、固定 HTTPS 域名和同机反向代理。应用进程继续监听回环地址，反向代理保留网站的 Host。通过正式收款账号设置真实商品和独立的服务端凭证，先复查正式权益及失败路径，再由真实买家走一笔正式订单。

- 模拟试用使用独立目录和 `TEAMPROOF_REVIEW_DEMO=1`。
- 沙箱服务使用 `TEAMPROOF_WATCHA_SANDBOX_KEY` 和 `TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID`。
- 正式服务使用 `TEAMPROOF_WATCHA_LIVE_KEY` 和 `TEAMPROOF_WATCHA_LIVE_ENTITLEMENT_ID`，并关闭公开模拟建单。使用建单命令创建评委或测试买家的独立项目。

提交前从另一台设备核对：固定网址能打开，组织者或买家能进入正确项目，支付后权益一次核销，成员能确认并下载对应交付。交易号与收款账号填写在赛事表单。[Windows 云主机示例](https://learn.microsoft.com/en-us/azure/virtual-machines/windows/quick-create-portal) · [爱猹收接入指引](https://pay.watcha.cn/agent.md)
