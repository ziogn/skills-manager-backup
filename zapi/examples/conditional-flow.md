# conditional-flow

演示条件步骤与「所属条件分支」：先查开关，再用条件步骤判断开关状态，最后按 true/false 走不同分支。
本流程在 mock 服务上跑：beta 开关关闭（false）、stable 开关开启（true），因此第 3 步被跳过、第 4/6 步执行、第 7 步被跳过。

## 公共参数声明

> ./params.json

## 前置条件

> ./login-flow.md

## 测试流程

### 1. 查询 beta 开关

#### url
GET {baseUrl}/api/flags/beta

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
2. `assert response.body.data.enabled == false, beta 开关应为关闭`

#### 前置操作

##### 1. 请求已组装
`assert request.url != null, '请求 URL 为空'`

#### 后置操作

##### 1. 响应正常
`assert response.code == 200, 响应异常`

### 2. 判断 beta 开关是否开启

#### 条件

1. `steps[1].response.body.data.enabled == true`
2. `param.token != null`

### 3. 查询用户详情（beta 开启时）

#### 所属条件分支
2:true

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
2. `assert response.body.data.name == '张三', 用户名称异常`

### 4. 查询 stable 开关（beta 关闭时）

#### 所属条件分支
2:false

#### url
GET {baseUrl}/api/flags/stable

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
2. `assert response.body.data.enabled == true, stable 开关应为开启`

### 5. 判断 stable 开关是否开启

#### 所属条件分支
2:false

#### 条件

1. `assert steps[4].response.body.data.enabled == true, 'stable 开关未开启'`

### 6. 查询订单列表（beta 关闭且 stable 开启）

#### 所属条件分支
2:false
5:true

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

### 7. 服务健康检查（beta 关闭且 stable 关闭）

#### 所属条件分支
2:false
5:false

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
