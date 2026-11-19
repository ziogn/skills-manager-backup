# user-flow

## 公共参数声明

> ./params.json

## 前置条件

> ./login-flow.md

### 1. 服务健康检查

#### url
GET {baseUrl}/api/health

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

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
| - | - | - | - | - |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.data.status == 'UP', 服务未就绪`

#### 前置操作

##### 1. 请求已组装
`assert request.url != null, '请求 URL 为空'`

#### 后置操作

##### 1. 响应正常
`assert response.code == 200, 响应异常`

## 测试流程

### 1. 查询用户详情

#### url
GET {baseUrl}/api/users/{userId}

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录令牌 | {token} |

#### path 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| userId | integer | 是 | 用户 ID | 1 |

#### query 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.name == '张三', 用户名称异常`

#### 前置操作

##### 1. 请求头 token 参数有值
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 请求正常
`assert response.code == 200, 响应异常`

### 2. 查询订单列表

#### url
GET {baseUrl}/api/orders

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录令牌 | {token} |

#### path 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### query 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| pageNum | integer | 是 | 页码 | 1 |
| pageSize | integer | 否 | 每页条数 | 10 |

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.data.records.length == 2, 订单条数异常`
3. `assert response.body.data.records.map(m=>m.value).reduce((a,b)=>a+b,0) == 30, 订单金额合计异常`

#### 前置操作

##### 1. 请求头 token 参数有值
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 请求正常
`assert response.code == 200, 响应异常`

### 3. 创建订单

#### url
POST {baseUrl}/api/orders

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Content-Type | string | 是 | 请求体类型 | application/json |
| token | string | 是 | 登录令牌 | {token} |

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
| userId | integer | 是 | 用户 ID | {1.response.body.data.id} |
| amount | number | 是 | 订单金额 | 100 |
| remark | string | 否 | 备注 | {remark} |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.orderId != null, 未返回订单号`

#### 前置操作

##### 1. 请求头 token 参数有值
`assert request.headers.token != null, '无 token'`

##### 2. 请求体含有 userId 字段
`assert 'userId' in request.body, '请求体没有 userId 属性'`

#### 后置操作

##### 1. 请求正常
`assert response.code == 200, 响应异常`

##### 2. 设置全局公共参数
`response.body.data.orderId => param.lastOrderId`

##### 3. 公共参数已写入
`assert param.lastOrderId != null, '订单号未写入公共参数'`
