# 注意事项

- 用户确认上海 aTrust 登录页 `58081/TCP` 允许所有 IPv4 来源。后续部署应保留这一公网绑定及两个代理端口的回环绑定，除非用户明确修改访问范围。
- 用户要求直接打开上海公网 HTTP 上的 aTrust 登录页，后续部署保持 Nginx 入口直接转发。Docker 登录页只发布至 `127.0.0.1:58082`。更新时在 `/opt/hziee-vpn` 运行 `docker compose`，使其同时加载 `compose.yaml` 与 `compose.override.yaml`。
- 用户指定使用官方 aTrust 客户端；二维码网页只承载该客户端的登录二维码，认证结果和会话必须回到该客户端。不能用学校门户网页认证或 ZJU-Connect 的 aTrust 协议支持替代官方客户端。
- 第三方扫码页必须核对成功消息的 targetOrigin；钉钉新版页面将目标限定为学校回调域名，不能仅凭二维码在 localhost 加载就认为认证回调可用。

- 用户明确要求钉钉二维码使用独立网页且不使用 VNC；不得以 noVNC 网页远程桌面或桌面截图替代。
- 学校钉钉实际认证类型为 `auth/dingtalk`；不能根据已有 OAuth2/CAS 代码假设兼容，须核对学校公开认证配置和实际扫码接口。

- “仅保留账号密码登录和验证码网页”包含对应客户端源码及完整可编译依赖链；不得用成品镜像替代。用户已明确要求克隆 ZJU-Connect、设置学校地址并由 GitHub 编译镜像，保留完整源码、测试和许可证。

- 公开仓库的代码、说明、memory 和开发日志均须脱敏；部署授权不包含公开真实 VPS 地址。SSH 示例使用明确标注的占位符，提交前检查全部待提交文件。
- 历史脱敏只重写受影响提交区间，保留此前上游提交及签名；强制更新远端必须有明确授权并使用带预期旧哈希的 --force-with-lease。
- 用户偏好直接操作已登录的 Termius 会话，优先复用该会话。
- 用户所说的 hi-Al 指 Termius 中的 HK-AK；部署前按此名称核对目标。
- 官方 ZJU-Connect 重试目标已由用户明确指定为 HK-AK；英国服务器只作为网络连通性对照，不沿用为登录或部署目标。
- 选择客户端前确认实际认证方式；用户已补充门户直接密码登录条件，不能继续假设只能钉钉扫码。
- EasyConnect CLI 不支持 aTrust；密码登录可使用 ZJU-Connect 的 aTrust 模式，先用 `-auth-info` 查询真实登录域，不猜测为 Radius。
- 学校入口包含 aTrust 标识，应按 aTrust 部署，不能仅根据仓库名称选择 EasyConnect。
- Termius 命令使用 paste 并单独 Return，避免 typeText 丢失 shell 标点。
- Debian 13 使用 --no-install-recommends 安装 docker.io 时需显式安装 docker-cli。
- ZJU-Connect 1.3.1 的终端验证码输入使用包含 `coordinates`、`width`、`height` 的完整 JSON 对象；宽高采用验证码原图尺寸。
