#pragma once

#include <stddef.h>
#include <stdint.h>

enum TensorDType {
    TENSOR_DTYPE_FLOAT32 = 0,
    TENSOR_DTYPE_INT8    = 1,
    TENSOR_DTYPE_UINT8   = 2,
    TENSOR_DTYPE_INT16   = 3,
    TENSOR_DTYPE_INT32   = 4,
};

struct Tensor {
    TensorDType dtype;
    size_t dims[4];
    size_t num_dims;
    const uint8_t* data;
    size_t size_bytes;
};
