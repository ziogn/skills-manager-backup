# 创建订单

## url

POST {baseUrl}/api/orders

## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录后拿到的访问令牌 | {token} |
| Content-Type | string | 是 | 请求体类型 | application/json |

## path 参数

无

## query 参数

无

## param 参数

无

## 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| userId | integer | 是 | 下单用户 ID | 1 |
| amount | number | 是 | 订单金额 | 30 |
| remark | string | 否 | 订单备注 | {remark} |

## 响应体结构

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| code | integer | 是 | 业务码，0 表示成功 | 0 |
| data.orderId | string | 是 | 订单号 | ORD-0001 |
| data.amount | number | 是 | 订单金额 | 30 |

## 响应体示例

```json
{
  "code": 0,
  "message": "ok",
  "data": { "orderId": "ORD-0001", "userId": 1, "amount": 30, "remark": "auto-api-test 示例订单" }
}
```

## 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.orderId != null, 订单号为空`

## 前置操作

无

## 后置操作

### 1. 记录订单号
`response.body.data.orderId => param.lastOrderId`
