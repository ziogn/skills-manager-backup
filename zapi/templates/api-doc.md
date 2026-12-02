<!--
  zapi 接口文档模板：一个文件只描述一个接口。

  - 存放位置由项目根目录 .zapi/config.json 的 apiPath 决定，例如 {"apiPath": "docs/apiCollects"}。
  - 文件名规范：[接口描述]-[接口路径(/→-)]-[接口请求方式].md，例如 添加用户-api-student-add-post.md。
    用 new-doc "添加用户" --url /api/student/add --method POST 可直接按规范生成文件名并预填 url 段。
  - 一级标题写接口描述，不需要与文件名完全相同。
  - 二级标题固定 11 个且顺序不能变：url、请求头参数、path 参数、query 参数、param 参数、请求体参数、响应体结构、响应体示例、断言、前置操作、后置操作。
  - 参数表表头固定：参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例；没有内容写「无」。
  - param 参数与请求体参数（JSON）互斥；编码由请求头参数里的 Content-Type 决定：application/x-www-form-urlencoded（默认）或 multipart/form-data。
  - 需要上传文件时，param 参数里把参数类型写成 file，参数示例写文件路径（相对本文档，或绝对路径），并在请求头参数声明 Content-Type: multipart/form-data。
  - 响应体结构、响应体示例只作文档，不参与执行。
  - 断言、前置操作、后置操作会被引用它的测试流程继承，流程里还能继续叠加。
  - 前置操作/后置操作下的步骤用三级标题（### 1. 步骤名），测试流程里对应的是五级标题。
-->
# 接口描述

## url

POST {baseUrl}/api/example

## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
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
| name | string | 是 | 名称 | demo |

## 响应体结构

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| code | integer | 是 | 业务码，0 表示成功 | 0 |
| data.id | integer | 是 | 主键 | 1 |

## 响应体示例

```json
{
  "code": 0,
  "message": "ok",
  "data": { "id": 1 }
}
```

## 断言

1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`

## 前置操作

无

## 后置操作

无
