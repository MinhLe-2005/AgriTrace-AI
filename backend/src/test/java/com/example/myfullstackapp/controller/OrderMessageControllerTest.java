package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.entity.Farm;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.OrderMessage;
import com.example.myfullstackapp.repository.FarmRepository;
import com.example.myfullstackapp.repository.OrderMessageRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.service.FarmerOwnershipResolver;
import com.example.myfullstackapp.service.LoyaltyService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OrderMessageControllerTest {

    private OrderRepository orderRepository;
    private OrderMessageRepository orderMessageRepository;
    private UserRepository userRepository;
    private FarmRepository farmRepository;
    private FarmerOwnershipResolver ownershipResolver;
    private OrderMessageController controller;

    private final Authentication customerAuth = new UsernamePasswordAuthenticationToken(
            "khach@agri.vn", "pw", List.of(new SimpleGrantedAuthority("ROLE_USER")));
    private final Authentication farmerAuth = new UsernamePasswordAuthenticationToken(
            "farmer@agritrace.vn", "pw", List.of(new SimpleGrantedAuthority("ROLE_FARMER")));
    private final Authentication distributorAuth = new UsernamePasswordAuthenticationToken(
            "ship@agritrace.vn", "pw", List.of(new SimpleGrantedAuthority("ROLE_DISTRIBUTOR")));
    private final Authentication adminAuth = new UsernamePasswordAuthenticationToken(
            "admin@agritrace.vn", "pw", List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

    private Order sampleOrder;

    @BeforeEach
    void setUp() {
        orderRepository = mock(OrderRepository.class);
        orderMessageRepository = mock(OrderMessageRepository.class);
        userRepository = mock(UserRepository.class);
        farmRepository = mock(FarmRepository.class);
        ownershipResolver = new FarmerOwnershipResolver(userRepository);
        controller = new OrderMessageController(
                orderRepository,
                orderMessageRepository,
                userRepository,
                farmRepository,
                ownershipResolver,
                mock(LoyaltyService.class),
                mock(SimpMessagingTemplate.class)
        );

        Farm farm = Farm.builder().id(1L).code("NT-DL-01").name("Nông Trại Xanh Đà Lạt").ownerId("farmer_hung").build();
        when(farmRepository.findAllByOrderByIdAsc()).thenReturn(List.of(farm));
        when(farmRepository.findByOwnerIdIgnoreCaseOrderByIdAsc("farmer_hung")).thenReturn(List.of(farm));
        when(userRepository.findByEmailIgnoreCase(anyString())).thenReturn(Optional.empty());

        sampleOrder = Order.builder()
                .id(10L)
                .orderCode("AGRI-101")
                .userEmail("khach@agri.vn")
                .distributorEmail("ship@agritrace.vn")
                .receiverName("Nguyễn An")
                .receiverPhone("0909123456")
                .receiverAddress("Q1, TP.HCM")
                .status("SHIPPING")
                .total(150_000L)
                .items(List.of(OrderItem.builder().name("Cải Xoăn Kale").origin("Nông Trại Xanh Đà Lạt").qty("1").price(150_000L).build()))
                .build();

        when(orderRepository.findByOrderCode("AGRI-101")).thenReturn(Optional.of(sampleOrder));
        when(orderRepository.save(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));
        when(orderMessageRepository.save(any(OrderMessage.class))).thenAnswer(inv -> {
            OrderMessage m = inv.getArgument(0);
            if (m.getId() == null) m.setId(99L);
            return m;
        });
    }

    @Test
    void enforcesStrictTwoPartyChannelIsolation() {
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN", null, farmerAuth));
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "DELIVERY", null, farmerAuth));
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN_DELIVERY", null, farmerAuth));

        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "SHOP", null, distributorAuth));
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN", null, distributorAuth));
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN_FARMER", null, distributorAuth));

        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN_FARMER", "ADMIN", customerAuth));
        assertThrows(AccessDeniedException.class,
                () -> controller.getMessages("AGRI-101", "ADMIN_DELIVERY", "ADMIN", customerAuth));
    }

    @Test
    void customerReportChatForwardsTranscriptOnlyToAdminChannel() {
        OrderMessage shopMsg1 = OrderMessage.builder()
                .id(1L).orderCode("AGRI-101").channel("SHOP").senderRole("CUSTOMER")
                .senderName("Nguyễn An").message("Rau có tươi không shop?").createdAt(LocalDateTime.now()).build();
        OrderMessage shopMsg2 = OrderMessage.builder()
                .id(2L).orderCode("AGRI-101").channel("SHOP").senderRole("FARMER")
                .senderName("Nhà vườn Đà Lạt").message("Nhắn Zalo riêng chuyển khoản nhé")
                .createdAt(LocalDateTime.now()).build();

        when(orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc("AGRI-101"))
                .thenReturn(List.of(shopMsg1, shopMsg2));

        var req = new OrderMessageController.ChatReportRequest(
                "SHOP", "CUSTOMER", "Gợi ý giao dịch ngoài sàn / lừa đảo",
                "Shop đòi chuyển khoản riêng", 2L, true, null, null);

        var res = controller.reportChat("AGRI-101", req, customerAuth);
        OrderMessage saved = (OrderMessage) res.data().get("message");

        assertEquals("ADMIN", saved.getChannel());
        assertEquals("CHAT_REPORTED", saved.getMessageType());
        assertTrue(saved.getMessage().contains("Nhắn Zalo riêng chuyển khoản nhé"));
        assertTrue(saved.getMessage().contains("[ĐÃ BÁO CÁO]"));
        assertTrue(Boolean.TRUE.equals(sampleOrder.getAdminSupportRequested()));
        verify(orderMessageRepository, times(1)).save(any(OrderMessage.class));
    }

    @Test
    void farmerReportChatUsesPrivateAdminFarmerChannelAndSeparateAdminInboxTicket() {
        OrderMessage shopMsg = OrderMessage.builder()
                .id(5L).orderCode("AGRI-101").channel("SHOP").senderRole("CUSTOMER")
                .senderName("Nguyễn An").message("Nói chuyện rất thô lỗ").createdAt(LocalDateTime.now()).build();
        OrderMessage custAdminMsg = OrderMessage.builder()
                .id(6L).orderCode("AGRI-101").channel("ADMIN").senderRole("CUSTOMER")
                .senderName("Nguyễn An").message("Khách hỏi admin riêng").createdAt(LocalDateTime.now()).build();

        when(orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc("AGRI-101"))
                .thenReturn(List.of(shopMsg));

        var req = new OrderMessageController.ChatReportRequest(
                "SHOP", "FARMER", "Ngôn từ thiếu chuẩn mực",
                "Khách dùng lời lẽ xúc phạm", 5L, true, null, null);

        var res = controller.reportChat("AGRI-101", req, farmerAuth);
        OrderMessage savedFarmerReport = (OrderMessage) res.data().get("message");
        assertEquals("ADMIN_FARMER", savedFarmerReport.getChannel());
        assertEquals("CHAT_REPORTED", savedFarmerReport.getMessageType());

        when(orderRepository.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(sampleOrder));
        when(orderMessageRepository.findByOrderCodeInOrderByCreatedAtAsc(List.of("AGRI-101")))
                .thenReturn(List.of(shopMsg, custAdminMsg, savedFarmerReport));

        // Admin inbox sees separate 1-on-1 tickets for ADMIN and ADMIN_FARMER
        var adminInbox = controller.getInbox(null, null, null, null, null, "ADMIN", "ADMIN", adminAuth).data();
        assertEquals(2, adminInbox.size());
        assertTrue(adminInbox.stream().anyMatch(c -> "ADMIN_FARMER".equals(c.getChannel()) && c.isHasChatReport()));
        assertTrue(adminInbox.stream().anyMatch(c -> "ADMIN".equals(c.getChannel()) && !c.isHasChatReport()));

        // Customer inbox never reveals ADMIN_FARMER unread count or text
        var custInbox = controller.getInbox(null, null, null, "khach@agri.vn", null, "CUSTOMER", null, customerAuth).data();
        assertEquals(1, custInbox.size());
        assertFalse(custInbox.getFirst().getLastMessage().contains("xúc phạm"));
    }

    @Test
    void distributorReportChatUsesPrivateAdminDeliveryChannel() {
        OrderMessage delivMsg = OrderMessage.builder()
                .id(7L).orderCode("AGRI-101").channel("DELIVERY").senderRole("CUSTOMER")
                .senderName("Nguyễn An").message("Không chịu nhận hàng dù đúng hẹn").createdAt(LocalDateTime.now()).build();
        when(orderMessageRepository.findByOrderCodeOrderByCreatedAtAsc("AGRI-101"))
                .thenReturn(List.of(delivMsg));

        var req = new OrderMessageController.ChatReportRequest(
                "DELIVERY", "DISTRIBUTOR", "Khách gây khó khăn khi giao nhận",
                "Cần Admin ghi nhận đối soát", 7L, true, null, null);

        var res = controller.reportChat("AGRI-101", req, distributorAuth);
        OrderMessage saved = (OrderMessage) res.data().get("message");
        assertEquals("ADMIN_DELIVERY", saved.getChannel());
        assertEquals("CHAT_REPORTED", saved.getMessageType());
        assertEquals("DISTRIBUTOR", saved.getSenderRole());
    }

    @Test
    void enforcesRealWorldDisplayNamesPerRole() {
        sampleOrder.setDriverName("Nguyễn Văn Thắng");

        var farmerReq = new OrderMessageController.SendMessageRequest();
        farmerReq.setSenderRole("FARMER");
        farmerReq.setSenderName("Tên Cá Nhân Chủ Vườn");
        farmerReq.setChannel("SHOP");
        farmerReq.setMessage("Vườn đã hái rau sáng nay ạ");
        OrderMessage farmerMsg = controller.sendMessage("AGRI-101", farmerReq, farmerAuth).data();
        assertEquals("Nông Trại Xanh Đà Lạt", farmerMsg.getSenderName());

        var adminReq = new OrderMessageController.SendMessageRequest();
        adminReq.setSenderRole("ADMIN");
        adminReq.setSenderName("Tên Cá Nhân Admin");
        adminReq.setChannel("ADMIN");
        adminReq.setMessage("Tổng đài đã tiếp nhận hỗ trợ đơn");
        OrderMessage adminMsg = controller.sendMessage("AGRI-101", adminReq, adminAuth).data();
        assertEquals("CSKH AgriTrace", adminMsg.getSenderName());

        var driverReq = new OrderMessageController.SendMessageRequest();
        driverReq.setSenderRole("DISTRIBUTOR");
        driverReq.setSenderName("Nick Tài Khoản Kho");
        driverReq.setChannel("DELIVERY");
        driverReq.setMessage("Em đang tới cổng giao hàng ạ");
        OrderMessage driverMsg = controller.sendMessage("AGRI-101", driverReq, distributorAuth).data();
        assertEquals("Nguyễn Văn Thắng", driverMsg.getSenderName());
    }
}
