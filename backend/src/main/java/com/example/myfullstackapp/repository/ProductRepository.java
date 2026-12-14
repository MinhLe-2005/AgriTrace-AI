package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.entity.Product;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface ProductRepository extends JpaRepository<Product, String> {
    List<Product> findByActiveTrue();
    long countByName(String name);

    @Query("select p.name, count(p) from Product p where p.name in :names group by p.name")
    List<Object[]> countNamesIn(@Param("names") Collection<String> names);
    List<Product> findByOwnerIdIgnoreCaseAndActiveTrue(String ownerId);
    List<Product> findByFarmCodeIgnoreCaseAndActiveTrue(String farmCode);
    List<Product> findByCategoryCodeAndActiveTrue(String categoryCode);
    List<Product> findByFeaturedTrueAndActiveTrue();
    Optional<Product> findByBatchCode(String batchCode);
    Optional<Product> findByBatchCodeIgnoreCase(String batchCode);
}
