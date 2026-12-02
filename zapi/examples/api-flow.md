# api-flow

## 公共参数声明

> ./params.json

## 前置条件

> ./login-flow.md

## 测试流程

### 1. 查询用户详情

> 查询用户详情-api-users-{id}-get.md

#### 断言

1. `assert response.body.data.email != null, 邮箱为空`

#### 后置操作

##### 1. 记录用户名
`response.body.data.name => param.userName`

### 2. 创建订单

> 创建订单-api-orders-post.md

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| --- | --- | --- | --- | --- |
| userId | integer | 是 | 下单用户 ID | {userId} |

#### 断言

1. `assert response.body.data.userId == 2, 覆盖的 userId 未生效`

#### 前置操作

##### 1. 令牌已就绪
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 金额一致
`assert response.body.data.amount == 30, 金额不一致`

### 3. 表单回显

> 表单回显-api-form-echo-post.md

#### param 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| --- | --- | --- | --- | --- |
| name | string | 是 | 回显字段 | {username} |

#### 断言

1. `assert response.body.data.keys.includes('name'), 表单字段丢失`

### 4. 上传头像

> 上传头像-api-upload-post.md

#### 断言

1. `assert response.body.data.fields.bizType === 'avatar', 普通字段丢失`
