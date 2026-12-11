package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.UserAddress;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface UserAddressRepository extends JpaRepository<UserAddress, Long> {
    List<UserAddress> findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(String userEmail);
    Optional<UserAddress> findByIdAndUserEmailIgnoreCase(Long id, String userEmail);
}
