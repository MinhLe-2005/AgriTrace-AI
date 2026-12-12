package com.example.myfullstackapp.dto.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SendOtpRequest(
        @NotBlank(message = "Email không được để trống")
        @Email(message = "Email không đúng định dạng")
        @Size(max = 254)
        String email,

        @NotBlank(message = "Tên tài khoản không được để trống")
        @Size(min = 3, max = 64, message = "Tên tài khoản phải có từ 3 đến 64 ký tự")
        String username
) { }
