# login-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 登录获取令牌

#### url
POST {baseUrl}/api/auth/login

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Content-Type | string | 是 | 请求体类型 | application/json |

#### path 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### query 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| username | string | 是 | 登录用户名 | {username} |
| password | string | 是 | 登录密码 | {password} |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.token != null, 未返回 token`

#### 前置操作

##### 1. 请求体包含用户名
`assert 'username' in request.body, '请求体没有 username 属性'`

#### 后置操作

##### 1. 写入访问令牌
`response.body.data.token => param.token`

##### 2. 用户信息正常
`assert response.body.data.user.id == 1, 用户 ID 异常`
