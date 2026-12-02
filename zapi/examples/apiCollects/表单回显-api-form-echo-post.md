# 表单回显

## url

POST {baseUrl}/api/form/echo

## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Content-Type | string | 是 | 表单类型 | application/x-www-form-urlencoded |

## path 参数

无

## query 参数

无

## param 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| name | string | 是 | 回显名称 | demo |

## 请求体参数

无

## 响应体结构

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| code | integer | 是 | 业务码，0 表示成功 | 0 |
| data.echo | string | 是 | 服务端回显的 name | demo |
| data.contentType | string | 是 | 服务端收到的 Content-Type | application/x-www-form-urlencoded |

## 响应体示例

```json
{
  "code": 0,
  "message": "ok",
  "data": { "echo": "demo", "contentType": "application/x-www-form-urlencoded", "keys": ["name"] }
}
```

## 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.data.echo == 'demo', 回显不一致`
3. `assert response.body.data.contentType.includes('application/x-www-form-urlencoded'), 不是表单提交`

## 前置操作

无

## 后置操作

无
