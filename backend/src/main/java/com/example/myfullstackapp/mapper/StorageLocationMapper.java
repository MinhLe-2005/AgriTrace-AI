package com.example.myfullstackapp.mapper;

import com.example.myfullstackapp.dto.warehouse.StorageLocationResponse;
import com.example.myfullstackapp.entity.StorageLocation;

import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

@Mapper(componentModel = "spring")
public interface StorageLocationMapper {
    @Mapping(target = "warehouseId", source = "warehouse.id")
    @Mapping(target = "zoneId", source = "zone.id")
    @Mapping(target = "zoneCode", source = "zone.code")
    @Mapping(target = "zoneName", source = "zone.name")
    @Mapping(target = "zoneType", source = "zone.zoneType")
    @Mapping(target = "zoneColorHex", source = "zone.colorHex")
    StorageLocationResponse toResponse(StorageLocation location);
}
