<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class PmSystemSpecification extends Model
{
    protected $table = 'pm_system_specifications';
    protected $guarded = [];
    protected $casts = ['structure' => 'array', 'references' => 'array', 'ideas' => 'array'];
}
