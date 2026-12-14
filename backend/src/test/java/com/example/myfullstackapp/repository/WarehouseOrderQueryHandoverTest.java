package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.service.WarehouseWeightService;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;

import java.math.BigDecimal;
import java.sql.ResultSet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WarehouseOrderQueryHandoverTest {
    @Test
    void shipmentItemHandoverChecksOnlyTheQuantityAllocatedToThatShipment() throws Exception {
        assertShipmentItemHandover(new BigDecimal("5.000"), true);
        assertShipmentItemHandover(new BigDecimal("4.000"), false);
    }

    private void assertShipmentItemHandover(BigDecimal handedOverKg, boolean expected) throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        WarehouseOrderQuery query = new WarehouseOrderQuery(jdbc, mock(WarehouseWeightService.class));

        doAnswer(invocation -> {
            String sql = invocation.getArgument(0);
            RowCallbackHandler callback = invocation.getArgument(1);
            if (sql.contains("sum(si.planned_quantity)")) {
                callback.processRow(row("5.000"));
            } else if (handedOverKg.signum() > 0) {
                callback.processRow(row(handedOverKg.toPlainString()));
            }
            return null;
        }).when(jdbc).query(anyString(), any(RowCallbackHandler.class), any(Object[].class));

        assertEquals(expected, query.hasCompleteHandover(42L, 87L));
    }

    private ResultSet row(String quantity) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString(1)).thenReturn("SKU:AVOCADO");
        when(rs.getBigDecimal(2)).thenReturn(new BigDecimal(quantity));
        return rs;
    }
}
