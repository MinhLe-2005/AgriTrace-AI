package com.example.myfullstackapp.dto.distributor;

import java.util.List;
import java.util.UUID;

/** Empty or omitted messageIds marks every incoming message in the shipment as read. */
public record MarkDistributorChatMessagesReadRequest(List<UUID> messageIds) { }
