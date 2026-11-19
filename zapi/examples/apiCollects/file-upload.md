# 上传头像

## url

POST {baseUrl}/api/upload

## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Content-Type | string | 是 | 声明 multipart；boundary 由脚本生成，不要手写 | multipart/form-data |

## path 参数

无

## query 参数

无

## param 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| bizType | string | 是 | 业务类型 | avatar |
| avatar | file | 是 | 头像文件，路径相对本文档所在目录 | ../fixtures/avatar.txt |

## 请求体参数

无

## 响应体结构

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| code | integer | 是 | 0 表示成功 | 0 |
| data.fields.bizType | string | 是 | 回显的普通字段 | avatar |
| data.files[0].filename | string | 是 | 上传文件名 | avatar.txt |
| data.contentType | string | 是 | 服务端收到的 Content-Type | multipart/form-data; boundary=... |

## 响应体示例

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "fields": { "bizType": "avatar" },
    "files": [{ "name": "avatar", "filename": "avatar.txt", "size": 27 }],
    "contentType": "multipart/form-data; boundary=----formdata-undici-0"
  }
}
```

## 断言

1. `assert response.body.code === 0, 上传失败`
2. `assert response.body.data.files[0].filename === 'avatar.txt', 文件名不对`
3. `assert response.body.data.contentType.includes('multipart/form-data'), 不是 multipart`

## 前置操作

无

## 后置操作

无
