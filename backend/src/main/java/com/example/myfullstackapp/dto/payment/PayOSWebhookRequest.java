package com.example.myfullstackapp.dto.payment;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Data;

@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class PayOSWebhookRequest {
    private String code;
    private String desc;
    private Boolean success;
    private JsonNode data;
    private String signature;
}
