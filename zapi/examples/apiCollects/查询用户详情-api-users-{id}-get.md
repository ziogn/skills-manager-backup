# 查询用户详情

## url

GET {baseUrl}/api/users/{id}

## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录后拿到的访问令牌 | {token} |

## path 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| id | integer | 是 | 用户 ID | 1 |

## query 参数

无

## param 参数

无

## 请求体参数

无

## 响应体结构

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| code | integer | 是 | 业务码，0 表示成功 | 0 |
| data.id | integer | 是 | 用户 ID | 1 |
| data.name | string | 是 | 用户名 | 张三 |
| data.email | string | 是 | 邮箱 | zhangsan@example.com |

## 响应体示例

```json
{
  "code": 0,
  "message": "ok",
  "data": { "id": 1, "name": "张三", "email": "zhangsan@example.com" }
}
```

## 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.id == 1, 用户 ID 不一致`

## 前置操作

无

## 后置操作

### 1. 用户名不能为空
`assert response.body.data.name != null, '用户名为空'`
