# api-flow

## 公共参数声明

> ./params.json

## 前置条件

> ./login-flow.md

## 测试流程

### 1. 查询用户详情

> user-detail.md

#### 断言

1. `assert response.body.data.email != null, 邮箱为空`

#### 后置操作

##### 1. 记录用户名
`response.body.data.name => param.userName`

### 2. 创建订单

> order-create.md

#### 前置操作

##### 1. 令牌已就绪
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 金额一致
`assert response.body.data.amount == 30, 金额不一致`

### 3. 表单回显

> form-echo.md

#### 断言

1. `assert response.body.data.keys.includes('name'), 表单字段丢失`

### 4. 上传头像

> file-upload.md

#### 断言

1. `assert response.body.data.fields.bizType === 'avatar', 普通字段丢失`
