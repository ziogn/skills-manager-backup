<!--
  auto-api-test 测试流程
  - 一级标题必须与文件名同名（例如 user-flow.md 的标题是 user-flow）。
  - 二级标题固定三个，顺序不能变：公共参数声明、前置条件、测试流程。
  - 前置条件与测试流程下的三级标题必须带序号：1.、2.、3.……
  - 每个接口步骤的四级标题按顺序：url、请求头参数、path 参数、query 参数、param 参数、请求体参数、断言、前置操作、后置操作。
  - 引用接口文档（> xxx.md）时不能再写 url；参数段可按参数名覆盖文档同名行，写「无」表示不覆盖。
  - 参数表表头固定：参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例。
  - 变量用 {} 包裹：{baseUrl} 取公共参数，{2.response.body.data.name} 取第 2 步响应。
  - params.json 为空时运行会报「未定义」，先补 baseUrl 等公共参数。
-->
# test-flow

## 公共参数声明

> ./params.json

## 前置条件

无

<!--
  前置条件两种写法，可同时使用（先按顺序执行引用的文件，再执行本节的接口步骤）：
  1. 引用其他 Markdown 测试文件：
     > ./login-flow.md
  2. 像测试流程一样声明接口步骤：
     ### 1. 登录
     #### url
     POST {baseUrl}/api/auth/login
     ……
-->

## 测试流程

### 1. 示例接口

#### url
GET {baseUrl}/api/example/{id}

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Accept | string | 否 | 期望的响应类型 | application/json |

#### path 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| id | integer | 是 | 资源 ID | 1 |

#### query 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| verbose | boolean | 否 | 是否返回详情 | true |

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| - | - | - | - | - |

#### 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`

#### 前置操作

##### 1. 请求已组装
`assert request.url != null, '请求 URL 为空'`

#### 后置操作

##### 1. 响应正常
`assert response.code == 200, 响应异常`
