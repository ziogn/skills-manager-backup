# 富友支付API文档更新报告

**更新日期**: 2026-04-28
**新API文档**: `/home/danny/.claude/channels/feishu-mirror/inbox/1777340846096-file_v3_00116_ded3fba9-f7ff-41ba-b966-6ffb6d19ceeg.md`
**本地项目**: `/home/danny/Projects/fuioupay-pay-skill/docs/`

---

## 更新概览

本次更新对比了新API文档与本地文档的差异，共更新了 **15个接口文档**。主要变更包括：
- 字段增减
- 字段类型/长度调整
- 必填/非必填变化
- 新增订单类型
- 新增reserved_字段

---

## 详细变更

### 3.1 条码支付 (3.1-barcode-pay.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | order_type | 支持更多订单类型：DIGICCY(数字货币) |
| 新增 | goods_detail | 单品优惠功能字段 |
| 新增 | addn_inf | 附加数据，支持微信点餐数据回传 |
| 新增 | goods_tag | 商品标记 |
| 新增 | sence | 支付场景：1-条码支付，2-声波支付，3-刷脸支付 |
| 新增 | reserved_sub_appid | 子商户公众号id |
| 新增 | reserved_limit_pay | 限制支付：no_credit/credit_group |
| 新增 | reserved_expire_minute | 交易关闭时间，默认120min |
| 新增 | reserved_fy_term_id | 富友终端号 |
| 新增 | reserved_fy_term_type | 富友终端类型 |
| 新增 | reserved_fy_term_sn | 终端序列号 |
| 新增 | reserved_device_info | 设备信息 |
| 新增 | reserved_ali_extend_params | 花呗分期/信用卡分期参数(JSON) |
| 新增 | reserved_store_code | 门店id |
| 新增 | reserved_alipay_store_id | 支付宝店铺编号 |
| **新增(必填)** | reserved_terminal_info | 终端信息说明字段（259号文）|
| 新增 | reserved_business_params | 商户业务信息 |
| 新增 | reserved_scene_info | 场景信息 |

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | total_amount | 订单金额(改为total_amount) |
| 新增 | reserved_fy_order_no | 富友订单号 |
| 新增 | reserved_mchnt_order_no | 商户订单号 |
| 新增 | reserved_fy_settle_dt | 富友交易日期 |
| 新增 | reserved_coupon_fee | 优惠金额（分） |
| 新增 | reserved_buyer_logon_id | 买家渠道登录账号 |
| 新增 | reserved_fund_bill_list | 支付宝交易资金渠道 |
| 新增 | reserved_fy_trace_no | 富友系统内部追踪号 |
| 新增 | reserved_channel_order_id | 条码流水号 |
| 新增 | reserved_is_credit | 信用卡标识 |
| 新增 | reserved_txn_fin_ts | 用户支付时间 |
| 新增 | reserved_settlement_amt | 应结算订单金额 |
| 新增 | reserved_bank_type | 付款方式 |
| 新增 | reserved_promotion_detail | 微信营销详情 |
| 新增 | reserved_voucher_detail_list | 支付宝优惠券信息 |
| 新增 | reserved_discount_goods_detail | 支付宝单品券信息 |
| 新增 | reserved_hb_is_seller | 商户出息标识 |
| 新增 | reserved_service_charge_flag | 手续费减免标识 |
| 新增 | reserved_sub_mchnt_cd | 交易子商户号 |
| 新增 | reserved_trade_type | 交易类型 |

---

### 3.2 主扫统一下单 (3.2-qrcode-pay.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增PY68(银联分期-商户贴息)、PY69(银联分期-持卡人贴息)、DIGICCY(数字货币)；**删除** BESTPAY(翼支付)、WXXS(微信线上) |
| 新增 | goods_detail | 单品优惠功能字段 |
| 新增 | addn_inf | 附加数据 |
| **必填变化** | reserved_expire_minute | 从非必填改为**必填** |
| 新增 | reserved_limit_pay | 限制支付 |
| 新增 | reserved_fy_term_id | 富友终端号 |
| 新增 | reserved_fy_term_type | 富友终端类型 |
| 新增 | reserved_fy_term_sn | 终端序列号 |
| 新增 | reserved_device_info | 设备信息 |
| 新增 | reserved_ali_extend_params | 花呗分期/信用卡分期/银联分期参数 |
| 新增 | reserved_store_code | 门店id |
| 新增 | reserved_alipay_store_id | 支付宝店铺编号 |
| 新增 | reserved_terminal_info | 终端信息说明字段 |
| 新增 | reserved_business_params | 商户业务信息 |

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | session_id | 预支付交易会话标识 |
| 新增 | qr_code | 二维码链接 |
| 新增 | reserved_fy_order_no | 富友订单号 |
| 新增 | reserved_fy_trace_no | 富友系统内部追踪号 |
| 新增 | reserved_channel_order_id | 条码流水号 |

---

### 3.3 公众号/服务窗/小程序统一下单 (3.3-jsapi-pay.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | trade_type | 新增LPXS(小程序线上)、JDBT(京东白条用户贴息)、JDBTSH(京东白条商户贴息)；**删除** APPLEPAY(APPLE相机扫码，已停用) |
| 新增 | goods_detail | 单品优惠功能字段 |
| 新增 | goods_tag | 商品标记 |
| 新增 | product_id | 商品标识 |
| 新增 | addn_inf | 附加数据 |
| 新增 | limit_pay | 限制支付 |
| 新增 | sub_openid | 子商户用户标识（支付宝服务窗必填） |
| 新增 | sub_appid | 子商户公众号id |
| 新增 | reserved_expire_minute | 交易关闭时间 |
| 新增 | reserved_fy_term_id | 富友终端号 |
| 新增 | reserved_fy_term_type | 富友终端类型 |
| 新增 | reserved_txn_bonus | 积分抵扣金额 |
| 新增 | reserved_fy_term_sn | 终端序列号 |
| 新增 | reserved_device_info | 设备信息 |
| 新增 | reserved_ali_extend_params | 花呗分期/京东白条参数 |
| 新增 | reserved_store_code | 门店id |
| 新增 | reserved_alipay_store_id | 支付宝店铺编号 |
| 新增 | reserved_user_truename | 姓名 |
| 新增 | reserved_user_creid | 身份证 |
| 新增 | reserved_terminal_info | 终端信息说明字段 |
| 新增 | reserved_business_params | 商户业务信息 |
| 新增 | reserved_scene_info | 场景信息 |
| 新增 | reserved_front_url | 云闪付支付成功跳转页面 |
| 新增 | reserved_reserved_front_fail_url | 云闪付支付未完成跳转 |

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | sub_mer_id | 支付通道对应的子商户识别码 |
| 新增 | qr_code | 二维码链接（APPLEPAY/UNIONPAY/JDBT时返回）|
| 新增 | sub_appid | 子商户公众号id |
| 新增 | sub_openid | 子商户用户标识 |
| 新增 | sdk_partnerid | trade_type为APP时返回 |
| 新增 | reserved_fy_order_no | 富友订单号 |
| 新增 | reserved_fy_settle_dt | 富友交易日期 |
| 新增 | reserved_transaction_id | 渠道交易流水号（FWC/MPAY时返回）|
| 新增 | reserved_fy_trace_no | 富友系统内部追踪号 |
| 新增 | reserved_pay_info | 支付参数 |
| 新增 | reserved_channel_order_id | 条码流水号 |
| 新增 | reserved_addn_inf | 附加数据 |

---

### 3.4 订单查询 (3.4-order-query.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增PY68、PY69、JDBT |

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | addn_inf | 附加数据 |
| 新增 | reserved_coupon_fee | 优惠金额（分） |
| 新增 | reserved_buyer_logon_id | 买家渠道登录账号 |
| 新增 | reserved_fund_bill_list | 支付宝交易资金渠道 |
| 新增 | reserved_fy_trace_no | 富友系统内部追踪号 |
| 新增 | reserved_channel_order_id | 条码流水号 |
| 新增 | reserved_fy_term_id | 富友终端号 |
| 新增 | reserved_is_credit | 信用卡标识 |
| 新增 | reserved_txn_fin_ts | 用户支付时间 |
| 新增 | reserved_settlement_amt | 应结算订单金额 |
| 新增 | reserved_bank_type | 付款方式 |
| 新增 | reserved_promotion_detail | 微信营销详情 |
| 新增 | reserved_voucher_detail_list | 支付宝优惠券信息 |
| 新增 | reserved_discount_goods_detail | 支付宝单品券信息 |
| 新增 | reserved_hb_is_seller | 商户出息标识 |
| 新增 | reserved_service_charge_flag | 手续费减免标识 |
| 新增 | reserved_sub_mchnt_cd | 交易子商户号 |
| 新增 | reserved_trade_type | 交易类型 |

---

### 3.5 支付结果通知 (3.5-notify.md)

#### 回调请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增FWC、LETPAY、MPAY、UPBXJS、DIGICCY、PY68、PY69、JDBT |
| 新增 | curr_type | 货币类型 |
| 新增 | reserved_fund_bill_list | 支付宝交易资金渠道 |
| 新增 | reserved_channel_order_id | 条码流水号 |
| 新增 | reserved_addn_inf | 附加数据 |
| 新增 | reserved_settlement_amt | 应结算订单金额 |
| 新增 | reserved_bank_type | 付款方式 |
| 新增 | reserved_promotion_detail | 微信营销详情 |
| 新增 | reserved_hb_is_seller | 商户出息标识 |
| 新增 | reserved_service_charge_flag | 手续费减免标识 |
| 新增 | reserved_voucher_detail_list | 支付宝优惠券信息 |
| 新增 | reserved_discount_goods_detail | 支付宝单品券信息 |
| 新增 | reserved_sub_mchnt_cd | 交易子商户号 |

---

### 3.6 退款申请 (3.6-refund.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增PY68、PY69、WXXS、JDBT、JDBTSH |
| 新增 | reserved_origi_dt | 原交易日期（支持360天退款）|
| 新增 | reserved_addn_inf | 附加数据 |
| 新增 | reserved_refund_desc | 退款原因 |

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | reserved_refund_amt | 退款金额 |
| 新增 | reserved_fy_trace_no | 富友系统内部追踪号 |
| 新增 | reserved_anct_type | 退款账户类型（1:退款专户）|

---

### 3.7 关闭订单 (3.7-close.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增WXAPP(微信APP)、WXH5(微信H5) |
| 字段变化 | sub_appid | 从非必填改为：子商户配置多个公众号时必填 |

---

### 3.8 撤销接口 (3.8-revoke.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | order_type | 新增JDBT(京东用户贴息)、JDBTSH(京东白条商户贴息) |

---

### 3.9 退款查询 (3.9-refund-query.md)

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | reserved_promotion_detail | 优惠信息 |
| 新增 | reserved_anct_type | 退款账户类型 |

---

### 3.10 历史订单查询 (3.10-history-query.md)

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | reserved_buyer_logon_id | 买家渠道登录账号 |
| 新增 | reserved_fund_bill_list | 支付宝交易资金渠道 |
| 新增 | reserved_fy_term_id | 富友终端号 |

---

### 3.11 授权码查询openid (3.11-auth-code.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | sub_appid | 说明细化：微信为子商户公众账号ID，银联为UnionPay/1.0 CloudPay |
| 字段变化 | order_type | 支持UNIONPAY(银联) |
| 新增 | order_amt | 订单金额（暂时无用）|

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | sub_openid | 用户在子商户appid下的唯一标识 |

---

### 3.12 服务商模式获取openid (3.12-servicer-openid.md)

**说明**: 本接口为GET请求，通过重定向方式获取openid，与本地文档描述方式差异较大，已按新API更新。

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | ins_cd | 长度从15改为13 |
| 字段变化 | redirect_uri | 说明细化 |

---

### 3.13 微信委托代扣 (3.13-delegate-pay.md)

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | reserved_trade_state | 交易状态（K12_OFFLINE_FACE场景） |
| 新增 | reserved_accept_time | 受理时间 |
| 新增 | reserved_error_type | 扣款错误类型 |
| 新增 | reserved_debt_state | 欠款状态 |
| 新增 | reserved_repayment_transaction_id | 微信还款订单号 |
| 新增 | reserved_busi_data | 业务特有订单数据 |

---

### 3.14 微信委托代扣查询 (3.14-delegate-query.md)

#### 响应报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 新增 | reserved_auth_openid | 授权用户标识 |
| 新增 | reserved_error_type | 扣款错误类型 |
| 新增 | reserved_debt_state | 欠款状态 |
| 新增 | reserved_repayment_transaction_id | 微信还款订单号 |
| 新增 | reserved_busi_data | 业务特有订单数据 |

---

### 3.15 交易手续费推送 (3.15-fee-push.md)

#### 请求报文变更

| 变更类型 | 字段 | 变更说明 |
|----------|------|----------|
| 字段变化 | fee_amt | 标注已废弃，建议使用reserved_paidin_amt、reserved_receivable_amt |
| 新增 | reserved_discount_amt | 减免手续费金额（已废弃）|
| 新增 | reserved_set_cd | 交易手续费扣率模版 |
| 新增 | reserved_bank_active_id | 银行活动号 |
| 新增 | reserved_bank_active_name | 银行活动名称 |
| 新增 | reserved_bank_active_deduction_fee | 银行活动减免手续费金额 |
| 新增 | reserved_bank_active_package_quota | 银行活动额度包总额度 |
| 新增 | reserved_receivable_amt | 实收商户手续费金额 |
| 新增 | reserved_paidin_amt | 应收商户手续费金额 |
| 新增 | reserved_card_discount_rate_flag | 外卡交易费率标识 |
| 新增 | reserved_busi_cd | 业务代码 |

---

### error-codes.md

| 变更类型 | 内容 | 变更说明 |
|----------|------|----------|
| 新增 | 委托代扣交易状态 | added reserved_trade_state状态码 |
| 新增 | 委托代扣欠款状态 | added reserved_debt_state状态码 |
| 新增 | 历史订单查询状态 | added REVOKED状态码 |

---

## 总结

本次更新共涉及 **15个文档**，主要变更点：

1. **新增大量reserved_字段**：几乎每个接口都新增了reserved_开头的扩展字段
2. **订单类型扩展**：新增JDBT(京东白条)、JDBTSH(京东白条商户贴息)、PY68/PY69(银联分期)、DIGICCY(数字货币)、LPXS(小程序线上)等
3. **删减部分订单类型**：BESTPAY(翼支付)、WXXS(微信线上)、APPLEPAY在部分接口中被标记为删除或停用
4. **必填/非必填调整**：reserved_expire_minute在3.2接口中从非必填改为必填
5. **新增终端信息字段**：reserved_terminal_info在3.1接口中成为必填字段（259号文要求）
6. **手续费推送字段扩展**：3.15接口新增多个手续费相关字段

建议对接时注意：
- 关注reserved_开头字段的兼容性问题
- 注意必填字段的变化
- 银联分期、京东白条等新业务类型的支持
